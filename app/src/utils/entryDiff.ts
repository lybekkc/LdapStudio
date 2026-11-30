import type { LdapEntry, LdapMod } from "../types";

export type DiffStatus = "equal" | "changed" | "onlyLocal" | "onlyRemote";

export interface AttrDiff {
  /** Attribute name as shown (local spelling preferred) */
  name: string;
  local: string[];
  remote: string[];
  status: DiffStatus;
  isOperational: boolean;
  /** Naming (RDN) attribute of the local entry — cannot be changed with modify */
  isRdn: boolean;
}

// objectClass names are case-insensitive; other values are compared exactly
const CASE_INSENSITIVE_VALUES = new Set(["objectclass"]);

function normalised(attr: string, values: string[]): string[] {
  const ci = CASE_INSENSITIVE_VALUES.has(attr.toLowerCase());
  return values.map((v) => (ci ? v.toLowerCase() : v)).sort();
}

function sameValues(attr: string, a: string[], b: string[]): boolean {
  const x = normalised(attr, a);
  const y = normalised(attr, b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** Attribute names of the first RDN component, lower-cased (handles multi-valued RDNs). */
export function rdnAttributes(dn: string): Set<string> {
  const rdn = dn.split(/(?<!\\),/)[0] ?? "";
  return new Set(rdn.split(/(?<!\\)\+/).map((p) => p.split("=")[0].trim().toLowerCase()).filter(Boolean));
}

/** Compare two entries attribute by attribute (attribute names case-insensitive). */
export function diffEntries(local: LdapEntry, remote: LdapEntry): AttrDiff[] {
  const rdn = rdnAttributes(local.dn);
  const remoteByName = new Map(remote.attributes.map((a) => [a.name.toLowerCase(), a]));
  const seen = new Set<string>();
  const out: AttrDiff[] = [];

  for (const l of local.attributes) {
    const key = l.name.toLowerCase();
    seen.add(key);
    const r = remoteByName.get(key);
    out.push({
      name: l.name,
      local: l.values,
      remote: r?.values ?? [],
      status: !r ? "onlyLocal" : sameValues(key, l.values, r.values) ? "equal" : "changed",
      isOperational: l.isOperational || (r?.isOperational ?? false),
      isRdn: rdn.has(key),
    });
  }
  for (const r of remote.attributes) {
    const key = r.name.toLowerCase();
    if (seen.has(key)) continue;
    out.push({
      name: r.name, local: [], remote: r.values, status: "onlyRemote",
      isOperational: r.isOperational, isRdn: rdn.has(key),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** Whether a diff row can be applied to the local entry with a modify operation. */
export function isApplicable(d: AttrDiff): boolean {
  return d.status !== "equal" && !d.isOperational && !d.isRdn;
}

/** Modifications that make the selected local attributes identical to the remote entry. */
export function modsToMatchRemote(diffs: AttrDiff[], selected: Set<string>): LdapMod[] {
  const mods: LdapMod[] = [];
  for (const d of diffs) {
    if (!selected.has(d.name) || !isApplicable(d)) continue;
    if (d.status === "onlyRemote") mods.push({ op: "ADD", attr: d.name, values: d.remote });
    else if (d.status === "onlyLocal") mods.push({ op: "DELETE", attr: d.name, values: [] });
    else mods.push({ op: "REPLACE", attr: d.name, values: d.remote });
  }
  return mods;
}

/**
 * Suggest the DN to look up on another server: if the local DN lives under
 * `localBase`, re-root it under `remoteBase`; otherwise keep it unchanged.
 */
export function mapDnToBase(dn: string, localBase: string | null | undefined, remoteBase: string | null | undefined): string {
  if (!localBase || !remoteBase) return dn;
  const lower = dn.toLowerCase();
  const base = localBase.toLowerCase();
  if (lower === base) return remoteBase;
  if (lower.endsWith("," + base)) return dn.slice(0, dn.length - localBase.length) + remoteBase;
  return dn;
}
