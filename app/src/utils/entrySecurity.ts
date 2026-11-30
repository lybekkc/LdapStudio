import type { LdapEntry, LdapMod } from "../types";

// ─── Generic helpers ─────────────────────────────────────────────────────────

const GT_RE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:[.,]\d+)?(Z|[+-]\d{4})?$/;

/** Parse LDAP GeneralizedTime (e.g. 20240101120000Z, 20240101120000.0Z) to a Date. */
export function parseGeneralizedTime(v: string): Date | null {
  const m = v.trim().match(GT_RE);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = "00", tz = "Z"] = m;
  const off = tz === "Z" ? "Z" : `${tz.slice(0, 3)}:${tz.slice(3)}`;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${off}`);
  return isNaN(date.getTime()) ? null : date;
}

const FILETIME_EPOCH_DIFF_MS = 11644473600000n;
const FILETIME_NEVER = "9223372036854775807";

/** Parse an Active Directory FILETIME (100 ns ticks since 1601). 0 / max → null. */
export function parseFileTime(v: string): Date | null {
  const t = v.trim();
  if (!/^\d+$/.test(t) || t === "0" || t === FILETIME_NEVER) return null;
  const ms = BigInt(t) / 10000n - FILETIME_EPOCH_DIFF_MS;
  return new Date(Number(ms));
}

const vals = (e: LdapEntry, name: string): string[] =>
  e.attributes.find((a) => a.name.toLowerCase() === name.toLowerCase())?.values ?? [];
const first = (e: LdapEntry, name: string): string | undefined => vals(e, name)[0];
const has = (e: LdapEntry, name: string) => vals(e, name).length > 0;

// ─── Account / password policy status ────────────────────────────────────────

export type AccountKind = "openldap" | "389ds" | "ad";

export interface Fact {
  label: string;
  attr: string;
  value: string;
  date?: Date | null;
  /** Value is a DN that can be navigated to */
  isDn?: boolean;
  tone?: "ok" | "warn" | "danger";
}

export interface AccountAction {
  id: string;
  label: string;
  description: string;
  mods: LdapMod[];
  danger?: boolean;
}

export interface AccountStatus {
  kind: AccountKind;
  locked: boolean;
  disabled: boolean;
  mustChangePassword: boolean;
  /** Human-readable summary of the lock state */
  lockInfo?: string;
  facts: Fact[];
  actions: AccountAction[];
}

const OPENLDAP_PERMANENT_LOCK = "000001010000Z";
const UAC = {
  ACCOUNTDISABLE: 0x2,
  LOCKOUT: 0x10,
  PASSWD_NOTREQD: 0x20,
  DONT_EXPIRE_PASSWORD: 0x10000,
  SMARTCARD_REQUIRED: 0x40000,
  PASSWORD_EXPIRED: 0x800000,
} as const;

function openLdapStatus(e: LdapEntry): AccountStatus | null {
  const ppAttrs = ["pwdChangedTime", "pwdAccountLockedTime", "pwdFailureTime", "pwdReset", "pwdPolicySubentry", "pwdGraceUseTime", "pwdHistory"];
  if (!ppAttrs.some((a) => has(e, a))) return null;
  const lockedTime = first(e, "pwdAccountLockedTime");
  const failures = vals(e, "pwdFailureTime");
  const reset = first(e, "pwdReset")?.toUpperCase() === "TRUE";
  const facts: Fact[] = [];
  const add = (f: Fact) => facts.push(f);

  if (lockedTime) add({
    label: "Locked", attr: "pwdAccountLockedTime", value: lockedTime, tone: "danger",
    date: lockedTime === OPENLDAP_PERMANENT_LOCK ? null : parseGeneralizedTime(lockedTime),
  });
  if (has(e, "pwdChangedTime")) add({ label: "Password changed", attr: "pwdChangedTime", value: first(e, "pwdChangedTime")!, date: parseGeneralizedTime(first(e, "pwdChangedTime")!) });
  if (failures.length) {
    const last = failures.map(parseGeneralizedTime).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
    add({ label: "Failed logins", attr: "pwdFailureTime", value: String(failures.length), date: last, tone: "warn" });
  }
  if (reset) add({ label: "Must change password", attr: "pwdReset", value: "TRUE", tone: "warn" });
  const grace = vals(e, "pwdGraceUseTime");
  if (grace.length) add({ label: "Grace logins used", attr: "pwdGraceUseTime", value: String(grace.length), tone: "warn" });
  if (has(e, "pwdHistory")) add({ label: "Password history", attr: "pwdHistory", value: `${vals(e, "pwdHistory").length} stored` });
  if (has(e, "pwdPolicySubentry")) add({ label: "Policy", attr: "pwdPolicySubentry", value: first(e, "pwdPolicySubentry")!, isDn: true });

  const actions: AccountAction[] = [];
  if (lockedTime || failures.length) {
    const mods: LdapMod[] = [];
    if (lockedTime) mods.push({ op: "DELETE", attr: "pwdAccountLockedTime", values: [] });
    if (failures.length) mods.push({ op: "DELETE", attr: "pwdFailureTime", values: [] });
    actions.push({ id: "unlock", label: lockedTime ? "Unlock" : "Reset failure count", description: "Remove pwdAccountLockedTime / pwdFailureTime", mods });
  } else {
    actions.push({
      id: "lock", label: "Lock", danger: true,
      description: "Administratively lock the account (pwdAccountLockedTime = 000001010000Z)",
      mods: [{ op: "REPLACE", attr: "pwdAccountLockedTime", values: [OPENLDAP_PERMANENT_LOCK] }],
    });
  }
  actions.push(reset
    ? { id: "clear-reset", label: "Clear 'must change'", description: "Remove pwdReset", mods: [{ op: "DELETE", attr: "pwdReset", values: [] }] }
    : { id: "force-change", label: "Force password change", description: "Set pwdReset = TRUE", mods: [{ op: "REPLACE", attr: "pwdReset", values: ["TRUE"] }] });

  return {
    kind: "openldap",
    locked: !!lockedTime,
    disabled: false,
    mustChangePassword: reset,
    lockInfo: lockedTime ? (lockedTime === OPENLDAP_PERMANENT_LOCK ? "Locked by administrator (permanent)" : "Locked by password policy") : undefined,
    facts,
    actions,
  };
}

function ds389Status(e: LdapEntry, now: Date): AccountStatus | null {
  const attrs = ["nsAccountLock", "passwordRetryCount", "accountUnlockTime", "passwordExpirationTime", "passwordGraceUserTime", "retryCountResetTime"];
  if (!attrs.some((a) => has(e, a))) return null;
  const disabled = first(e, "nsAccountLock")?.toUpperCase() === "TRUE";
  const unlockTime = first(e, "accountUnlockTime");
  const unlockDate = unlockTime ? parseGeneralizedTime(unlockTime) : null;
  const permanent = !!unlockDate && unlockDate.getTime() <= 0;
  const locked = !!unlockTime && (permanent || (!!unlockDate && unlockDate > now));
  const retries = first(e, "passwordRetryCount");
  const expiration = first(e, "passwordExpirationTime");
  const expDate = expiration ? parseGeneralizedTime(expiration) : null;
  const expired = !!expDate && expDate.getTime() > 0 && expDate <= now;

  const facts: Fact[] = [];
  if (disabled) facts.push({ label: "Disabled", attr: "nsAccountLock", value: "TRUE", tone: "danger" });
  if (unlockTime) facts.push({ label: locked ? "Locked until" : "Lock expired", attr: "accountUnlockTime", value: unlockTime, date: permanent ? null : unlockDate, tone: locked ? "danger" : undefined });
  if (retries && retries !== "0") facts.push({ label: "Failed logins", attr: "passwordRetryCount", value: retries, tone: "warn" });
  if (expiration) facts.push({ label: expired ? "Password expired" : "Password expires", attr: "passwordExpirationTime", value: expiration, date: expDate, tone: expired ? "danger" : undefined });
  if (has(e, "passwordGraceUserTime")) facts.push({ label: "Grace logins used", attr: "passwordGraceUserTime", value: first(e, "passwordGraceUserTime")!, tone: "warn" });

  const actions: AccountAction[] = [];
  if (unlockTime || (retries && retries !== "0")) {
    const mods: LdapMod[] = [];
    if (retries && retries !== "0") mods.push({ op: "REPLACE", attr: "passwordRetryCount", values: ["0"] });
    if (unlockTime) mods.push({ op: "DELETE", attr: "accountUnlockTime", values: [] });
    actions.push({ id: "unlock", label: "Unlock", description: "Reset passwordRetryCount and remove accountUnlockTime", mods });
  }
  actions.push(disabled
    ? { id: "enable", label: "Enable", description: "Remove nsAccountLock", mods: [{ op: "DELETE", attr: "nsAccountLock", values: [] }] }
    : { id: "disable", label: "Disable", danger: true, description: "Set nsAccountLock = TRUE", mods: [{ op: "REPLACE", attr: "nsAccountLock", values: ["TRUE"] }] });

  return {
    kind: "389ds", locked, disabled, mustChangePassword: expired,
    lockInfo: locked ? (permanent ? "Locked (until administrator unlocks)" : "Locked by password policy") : undefined,
    facts, actions,
  };
}

function adStatus(e: LdapEntry): AccountStatus | null {
  const uacRaw = first(e, "userAccountControl");
  if (uacRaw === undefined) return null;
  const uac = parseInt(uacRaw, 10) || 0;
  const disabled = (uac & UAC.ACCOUNTDISABLE) !== 0;
  const lockoutTime = first(e, "lockoutTime");
  const lockDate = lockoutTime ? parseFileTime(lockoutTime) : null;
  const locked = !!lockDate || (uac & UAC.LOCKOUT) !== 0;
  const pwdLastSet = first(e, "pwdLastSet");
  const mustChange = pwdLastSet === "0" || (uac & UAC.PASSWORD_EXPIRED) !== 0;

  const flags = Object.entries(UAC).filter(([, bit]) => (uac & bit) !== 0).map(([n]) => n);
  const facts: Fact[] = [
    { label: "userAccountControl", attr: "userAccountControl", value: `${uac} (0x${uac.toString(16)})${flags.length ? " " + flags.join(", ") : ""}`, tone: disabled ? "danger" : undefined },
  ];
  if (lockDate) facts.push({ label: "Locked since", attr: "lockoutTime", value: lockoutTime!, date: lockDate, tone: "danger" });
  if (pwdLastSet !== undefined) facts.push({ label: mustChange ? "Must change password" : "Password set", attr: "pwdLastSet", value: pwdLastSet, date: parseFileTime(pwdLastSet), tone: mustChange ? "warn" : undefined });
  const bad = first(e, "badPwdCount");
  if (bad && bad !== "0") facts.push({ label: "Failed logins", attr: "badPwdCount", value: bad, date: parseFileTime(first(e, "badPasswordTime") ?? "0"), tone: "warn" });
  const exp = first(e, "accountExpires");
  if (exp) facts.push({ label: "Account expires", attr: "accountExpires", value: parseFileTime(exp) ? exp : "never", date: parseFileTime(exp) });
  const lastLogon = first(e, "lastLogonTimestamp");
  if (lastLogon) facts.push({ label: "Last logon (approx.)", attr: "lastLogonTimestamp", value: lastLogon, date: parseFileTime(lastLogon) });

  const actions: AccountAction[] = [];
  if (locked) actions.push({ id: "unlock", label: "Unlock", description: "Set lockoutTime = 0", mods: [{ op: "REPLACE", attr: "lockoutTime", values: ["0"] }] });
  actions.push(disabled
    ? { id: "enable", label: "Enable", description: "Clear ACCOUNTDISABLE in userAccountControl", mods: [{ op: "REPLACE", attr: "userAccountControl", values: [String(uac & ~UAC.ACCOUNTDISABLE)] }] }
    : { id: "disable", label: "Disable", danger: true, description: "Set ACCOUNTDISABLE in userAccountControl", mods: [{ op: "REPLACE", attr: "userAccountControl", values: [String(uac | UAC.ACCOUNTDISABLE)] }] });
  if (!mustChange) actions.push({ id: "force-change", label: "Force password change", description: "Set pwdLastSet = 0", mods: [{ op: "REPLACE", attr: "pwdLastSet", values: ["0"] }] });

  return { kind: "ad", locked, disabled, mustChangePassword: mustChange, lockInfo: locked ? "Locked out" : undefined, facts, actions };
}

/** Detect account / password policy state for OpenLDAP ppolicy, 389-DS/RHDS and Active Directory. */
export function analyzeAccount(e: LdapEntry, now: Date = new Date()): AccountStatus | null {
  return adStatus(e) ?? ds389Status(e, now) ?? openLdapStatus(e);
}

// ─── Lifecycle metadata ──────────────────────────────────────────────────────

const LIFECYCLE: [string, string, "time" | "dn" | "text"][] = [
  ["createTimestamp", "Created", "time"],
  ["whenCreated", "Created", "time"],
  ["creatorsName", "Created by", "dn"],
  ["modifyTimestamp", "Modified", "time"],
  ["whenChanged", "Modified", "time"],
  ["modifiersName", "Modified by", "dn"],
  ["entryUUID", "Entry UUID", "text"],
  ["nsUniqueId", "Unique ID", "text"],
  ["objectGUID", "Object GUID", "text"],
  ["structuralObjectClass", "Structural class", "text"],
  ["hasSubordinates", "Has children", "text"],
  ["numSubordinates", "Children", "text"],
  ["entryCSN", "Entry CSN", "text"],
  ["subschemaSubentry", "Schema", "dn"],
];

export function lifecycleFacts(e: LdapEntry): Fact[] {
  const seen = new Set<string>();
  const out: Fact[] = [];
  for (const [attr, label, kind] of LIFECYCLE) {
    const v = first(e, attr);
    if (v === undefined || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, attr, value: v, date: kind === "time" ? parseGeneralizedTime(v) : undefined, isDn: kind === "dn" });
  }
  return out;
}

export function memberships(e: LdapEntry): string[] {
  return [...vals(e, "memberOf"), ...vals(e, "isMemberOf")];
}

// ─── Access control ──────────────────────────────────────────────────────────

export interface AciRule { allow: boolean; rights: string[]; subject: string }
export interface ParsedAci { name: string; targets: string[]; rules: AciRule[]; raw: string }

/** Best-effort parse of a Netscape/389-DS/OUD `aci` value. Returns null if it doesn't look like one. */
export function parseAci(raw: string): ParsedAci | null {
  const name = raw.match(/acl\s+"([^"]*)"/i)?.[1];
  if (name === undefined) return null;
  const head = raw.slice(0, raw.search(/\(\s*version/i));
  const targets = [...head.matchAll(/\(\s*(target\w*)\s*(!?=)\s*("[^"]*"|[^)]*)\)/gi)]
    .map((m) => `${m[1]} ${m[2]} ${m[3].trim()}`);
  const rules = [...raw.matchAll(/(allow|deny)\s*\(([^)]*)\)\s*([^;]*);/gi)].map((m) => ({
    allow: m[1].toLowerCase() === "allow",
    rights: m[2].split(",").map((r) => r.trim()).filter(Boolean),
    subject: m[3].trim(),
  }));
  return { name, targets, rules, raw };
}

export interface OlcAccessBy { who: string; access: string }
export interface ParsedOlcAccess { index: number | null; what: string; by: OlcAccessBy[]; raw: string }

/** Parse an OpenLDAP `olcAccess` value: `{0}to <what> by <who> <access> [control] ...` */
export function parseOlcAccess(raw: string): ParsedOlcAccess | null {
  const m = raw.trim().match(/^(?:\{(\d+)\})?\s*to\s+([\s\S]*)$/i);
  if (!m) return null;
  const index = m[1] !== undefined ? parseInt(m[1], 10) : null;
  // Tokenise respecting double quotes so DNs/regexes containing spaces stay intact
  const tokens = m[2].match(/"(?:[^"\\]|\\.)*"|[^\s"]*"(?:[^"\\]|\\.)*"\S*|\S+/g) ?? [];
  const byIdx = tokens.findIndex((t) => t.toLowerCase() === "by");
  const what = (byIdx === -1 ? tokens : tokens.slice(0, byIdx)).join(" ");
  const by: OlcAccessBy[] = [];
  let cur: string[] | null = null;
  for (const t of byIdx === -1 ? [] : tokens.slice(byIdx)) {
    if (t.toLowerCase() === "by") {
      if (cur) by.push(splitBy(cur));
      cur = [];
    } else cur?.push(t);
  }
  if (cur) by.push(splitBy(cur));
  return { index, what, by, raw };
}

const ACCESS_LEVELS = /^(?:self|realself)?(?:none|disclose|auth|compare|search|read|write|add|delete|manage|[=+-][mwardxcsn0]+)$/i;
function splitBy(tokens: string[]): OlcAccessBy {
  const i = tokens.findIndex((t, idx) => idx > 0 && ACCESS_LEVELS.test(t));
  if (i === -1) return { who: tokens.join(" "), access: "" };
  return { who: tokens.slice(0, i).join(" "), access: tokens.slice(i).join(" ") };
}

export function accessControl(e: LdapEntry) {
  return {
    aci: vals(e, "aci"),
    olcAccess: vals(e, "olcAccess"),
    hasNtSecurityDescriptor: has(e, "nTSecurityDescriptor"),
  };
}
