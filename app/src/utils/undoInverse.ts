import type { LdapMod } from "../types";

/**
 * Inverse of a single modification given the attribute's values before it ran.
 * ADD/DELETE of specific values get a value-level inverse so undo doesn't
 * rewrite large multi-valued attributes (e.g. group `member`); anything else
 * restores the previous values with REPLACE.
 */
export function inverseMod(mod: LdapMod, before: string[]): LdapMod {
  const had = new Set(before.map((v) => v.toLowerCase()));
  if (mod.op === "ADD" && mod.values.length && mod.values.every((v) => !had.has(v.toLowerCase())))
    return { op: "DELETE", attr: mod.attr, values: mod.values };
  if (mod.op === "DELETE" && mod.values.length && mod.values.every((v) => had.has(v.toLowerCase())))
    return { op: "ADD", attr: mod.attr, values: mod.values };
  return { op: "REPLACE", attr: mod.attr, values: before };
}
