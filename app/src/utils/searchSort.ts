import type { LdapEntry } from "../types";

export interface SearchSort {
  /** Attribute name, or "dn" for the full DN */
  attr: string;
  desc: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function sortKey(e: LdapEntry, attr: string): string | undefined {
  if (attr.toLowerCase() === "dn") return e.dn;
  const a = e.attributes.find((x) => x.name.toLowerCase() === attr.toLowerCase());
  return a?.values[0];
}

/** Locale-aware, numeric-aware stable sort. Entries missing the attribute go last. */
export function sortEntries(entries: LdapEntry[], sort: SearchSort): LdapEntry[] {
  const dir = sort.desc ? -1 : 1;
  return entries
    .map((e, i) => ({ e, i, k: sortKey(e, sort.attr) }))
    .sort((a, b) => {
      if (a.k === undefined && b.k === undefined) return a.i - b.i;
      if (a.k === undefined) return 1;
      if (b.k === undefined) return -1;
      return collator.compare(a.k, b.k) * dir || a.i - b.i;
    })
    .map((x) => x.e);
}
