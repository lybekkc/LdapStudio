import type { LdapEntry, LdapMod } from "../types";
import { escapeValue } from "./ldapFilter";

const vals = (e: LdapEntry, name: string): string[] =>
  e.attributes.find((a) => a.name.toLowerCase() === name.toLowerCase())?.values ?? [];

const ocs = (e: LdapEntry) => new Set(vals(e, "objectClass").map((o) => o.toLowerCase()));

export type MemberAttr = "member" | "uniqueMember" | "memberUid";

export interface GroupKind {
  /** Attribute holding the members */
  attr: MemberAttr;
  /** true if values are DNs, false for memberUid (plain uids) */
  dnValued: boolean;
  /** MUST attribute — removing the last value would violate the schema */
  required: boolean;
  /** Dynamic group (memberURL) — membership is computed by the server */
  dynamic: boolean;
}

/** Classify a group entry; returns null if the entry isn't a recognised group. */
export function groupKind(e: LdapEntry): GroupKind | null {
  const o = ocs(e);
  const dynamic = o.has("groupofurls");
  if (o.has("groupofnames")) return { attr: "member", dnValued: true, required: true, dynamic };
  if (o.has("groupofuniquenames")) return { attr: "uniqueMember", dnValued: true, required: true, dynamic };
  if (o.has("group")) return { attr: "member", dnValued: true, required: false, dynamic }; // Active Directory
  if (o.has("groupofmembers")) return { attr: "member", dnValued: true, required: false, dynamic };
  if (o.has("posixgroup")) return { attr: "memberUid", dnValued: false, required: false, dynamic };
  if (dynamic) return { attr: "member", dnValued: true, required: false, dynamic };
  return null;
}

/** Same as groupKind but based on the objectClass list from a search hit. */
export const groupKindOf = (objectClasses: string[]) =>
  groupKind({ dn: "", attributes: [{ name: "objectClass", values: objectClasses, isOperational: false }] });

export function groupMembers(e: LdapEntry): string[] {
  const k = groupKind(e);
  return k ? vals(e, k.attr) : [];
}

/** Filter for groups that contain `dn` (or `uid` for posixGroup). */
export function membershipFilter(dn: string, uid?: string): string {
  const d = escapeValue(dn);
  const parts = [`(member=${d})`, `(uniqueMember=${d})`];
  if (uid) parts.push(`(memberUid=${escapeValue(uid)})`);
  return `(|${parts.join("")})`;
}

const GROUP_OC_FILTER =
  "(|(objectClass=groupOfNames)(objectClass=groupOfUniqueNames)(objectClass=posixGroup)(objectClass=group)(objectClass=groupOfMembers))";

/** Filter for groups whose name matches `text` (substring). */
export function groupSearchFilter(text: string): string {
  const v = escapeValue(text.trim());
  return v ? `(&${GROUP_OC_FILTER}(|(cn=*${v}*)(description=*${v}*)))` : GROUP_OC_FILTER;
}

/** Filter for possible members (people or groups) matching `text`. */
export function memberSearchFilter(text: string): string {
  const v = escapeValue(text.trim());
  return `(|(cn=*${v}*)(uid=*${v}*)(mail=*${v}*)(displayName=*${v}*)(sAMAccountName=*${v}*))`;
}

/** Value to store for `member` given the group kind (DN or uid). */
export function memberValue(kind: GroupKind, member: LdapEntry): string | null {
  if (kind.dnValued) return member.dn;
  return vals(member, "uid")[0] ?? null;
}

export const addMemberMod = (kind: GroupKind, value: string): LdapMod =>
  ({ op: "ADD", attr: kind.attr, values: [value] });

export const removeMemberMod = (kind: GroupKind, value: string): LdapMod =>
  ({ op: "DELETE", attr: kind.attr, values: [value] });

/** First RDN value of a DN, for display. */
export function rdnValue(dn: string): string {
  const first = dn.match(/^((?:\\.|[^,])*)/)?.[1] ?? dn;
  const eq = first.indexOf("=");
  return eq >= 0 ? first.slice(eq + 1).replace(/\\(.)/g, "$1") : first;
}

export const sameDn = (a: string, b: string) =>
  a.replace(/\s*([,=])\s*/g, "$1").toLowerCase() === b.replace(/\s*([,=])\s*/g, "$1").toLowerCase();

/**
 * Expand nested group membership breadth-first. `fetch` returns the entry for a
 * DN (or null if missing). Cycles and repeats are visited once; stops at
 * `maxDepth` levels and `maxEntries` fetched entries.
 */
export async function expandNested(
  rootDn: string,
  fetch: (dn: string) => Promise<LdapEntry | null>,
  maxDepth = 5,
  maxEntries = 500,
): Promise<{ users: string[]; groups: string[]; truncated: boolean }> {
  const cache = new Map<string, Promise<LdapEntry | null>>();
  const get = (dn: string) => {
    const k = dn.toLowerCase();
    if (!cache.has(k)) { fetched++; cache.set(k, fetch(dn).catch(() => null)); }
    return cache.get(k)!;
  };
  const seen = new Set<string>([rootDn.toLowerCase()]);
  const users: string[] = [];
  const groups: string[] = [];
  let frontier = [rootDn];
  let fetched = 0;
  let truncated = false;
  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const next: string[] = [];
    for (const dn of frontier) {
      if (fetched >= maxEntries) { truncated = true; break; }
      const e = await get(dn);
      if (!e) continue;
      const k = groupKind(e);
      if (!k?.dnValued) continue;
      for (const m of vals(e, k.attr)) {
        const key = m.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(m);
      }
    }
    if (truncated) break;
    // Classify the next level: groups get expanded, others are leaf members
    for (const dn of next) {
      if (fetched >= maxEntries) { truncated = true; break; }
      const e = await get(dn);
      if (e && groupKind(e)?.dnValued) groups.push(dn); else users.push(dn);
    }
    frontier = groups.filter((g) => next.includes(g));
    if (depth === maxDepth - 1 && frontier.length) truncated = true;
  }
  return { users, groups, truncated };
}
