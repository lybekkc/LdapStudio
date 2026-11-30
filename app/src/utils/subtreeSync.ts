import type { LdapAttribute, LdapEntry, LdapMod, NewEntry, SubtreeEntry } from "../types";
import { diffEntries, modsToMatchRemote } from "./entryDiff";

export interface SyncOptions {
  sourceBase: string;
  targetBase: string;
  /** Delete target entries that don't exist in the source subtree */
  deleteExtraEntries: boolean;
  /** Remove attributes present on a target entry but not on its source entry */
  removeExtraAttrs: boolean;
  /** Re-root DN-valued attribute values (member, manager, …) from sourceBase to targetBase */
  rewriteDnValues: boolean;
  /** Attribute names (case-insensitive) never compared or written */
  ignoreAttrs: string[];
}

export type PlanItem =
  | { kind: "add"; dn: string; entry: NewEntry; skipped: string[] }
  | { kind: "modify"; dn: string; mods: LdapMod[]; skipped: string[] }
  | { kind: "delete"; dn: string };

export interface SyncPlan {
  items: PlanItem[];
  unchanged: number;
}

/** Split a DN on unescaped commas. */
export const dnParts = (dn: string) => dn.split(/(?<!\\),/).map((p) => p.trim()).filter(Boolean);

/** Case- and whitespace-insensitive DN key. */
export const normDn = (dn: string) =>
  dnParts(dn).map((p) => p.split(/(?<!\\)\+/).map((a) => {
    const i = a.indexOf("=");
    return i < 0 ? a.toLowerCase() : `${a.slice(0, i).trim()}=${a.slice(i + 1).trim()}`.toLowerCase();
  }).join("+")).join(",");

/** Re-root `dn` from `fromBase` to `toBase`; returns null if `dn` isn't under `fromBase`. */
export function rebase(dn: string, fromBase: string, toBase: string): string | null {
  const parts = dnParts(dn);
  const k = dnParts(fromBase).length;
  if (parts.length < k) return null;
  if (normDn(parts.slice(parts.length - k).join(",")) !== normDn(fromBase)) return null;
  const head = parts.slice(0, parts.length - k);
  return head.length ? `${head.join(",")},${toBase}` : toBase;
}

const depth = (dn: string) => dnParts(dn).length;

export function buildSyncPlan(source: SubtreeEntry[], target: SubtreeEntry[], opts: SyncOptions): SyncPlan {
  const ignore = new Set(opts.ignoreAttrs.map((a) => a.trim().toLowerCase()).filter(Boolean));
  const rebaseValues = opts.rewriteDnValues && normDn(opts.sourceBase) !== normDn(opts.targetBase);
  const targetByDn = new Map(target.map((t) => [normDn(t.dn), t]));
  const seen = new Set<string>();
  const adds: PlanItem[] = [];
  const mods: PlanItem[] = [];
  let unchanged = 0;

  const keep = (skip: Set<string>) => (a: LdapAttribute) =>
    !a.isOperational && !ignore.has(a.name.toLowerCase()) && !skip.has(a.name.toLowerCase());
  const sourceAttrs = (e: SubtreeEntry, skip: Set<string>) => e.attributes.filter(keep(skip))
    .map((a) => rebaseValues
      ? { ...a, values: a.values.map((v) => (v.includes("=") ? rebase(v, opts.sourceBase, opts.targetBase) : null) ?? v) }
      : a);

  for (const s of source) {
    const dn = rebase(s.dn, opts.sourceBase, opts.targetBase);
    if (!dn) continue;
    const key = normDn(dn);
    seen.add(key);
    const t = targetByDn.get(key);
    const binary = new Set([...s.binaryAttributes, ...(t?.binaryAttributes ?? [])].map((a) => a.toLowerCase()));
    const skipped = s.binaryAttributes.filter((a) => !ignore.has(a.toLowerCase()));

    if (!t) {
      adds.push({
        kind: "add", dn, skipped,
        entry: { dn, attributes: sourceAttrs(s, binary).map((a) => ({ op: "ADD" as const, attr: a.name, values: a.values })) },
      });
      continue;
    }
    const srcEntry: LdapEntry = { dn: t.dn, attributes: sourceAttrs(s, binary) };
    const tgtEntry: LdapEntry = { dn: t.dn, attributes: t.attributes.filter(keep(binary)) };
    const diffs = diffEntries(tgtEntry, srcEntry);
    const m = modsToMatchRemote(diffs, new Set(diffs.map((d) => d.name)))
      .filter((x) => opts.removeExtraAttrs || x.op !== "DELETE");
    if (m.length) mods.push({ kind: "modify", dn: t.dn, mods: m, skipped });
    else unchanged++;
  }

  const deletes: PlanItem[] = opts.deleteExtraEntries
    ? target.filter((t) => !seen.has(normDn(t.dn))).map((t) => ({ kind: "delete" as const, dn: t.dn }))
    : [];

  adds.sort((a, b) => depth(a.dn) - depth(b.dn));
  deletes.sort((a, b) => depth(b.dn) - depth(a.dn));
  return { items: [...adds, ...mods, ...deletes], unchanged };
}
