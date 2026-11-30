import type { LdapEntry, LdapMod } from "../types";

export type BulkOpKind = "ADD" | "REPLACE" | "DELETE";

/** One user-specified change applied to every selected entry. */
export interface BulkOp {
  op: BulkOpKind;
  attr: string;
  /**
   * Values (may contain `{{attr}}` placeholders, replaced with the entry's first value
   * of that attribute, or `{{dn}}`). For DELETE, an empty list removes the whole attribute.
   */
  values: string[];
}

export interface EntryPlan {
  dn: string;
  mods: LdapMod[];
  /** REPLACE mods that restore the touched attributes to their previous values */
  inverse: LdapMod[];
  /** Human-readable reasons why (parts of) the change is a no-op for this entry */
  notes: string[];
  /** Set when the entry can't be planned (e.g. a placeholder attribute is missing) */
  error?: string;
}

const PLACEHOLDER = /\{\{\s*([\w;-]+)\s*\}\}/g;

const findAttr = (entry: LdapEntry, name: string) =>
  entry.attributes.find((a) => a.name.toLowerCase() === name.toLowerCase());

/** Expand `{{attr}}` / `{{dn}}` placeholders; throws if a referenced attribute is missing. */
export function expandTemplate(value: string, entry: LdapEntry): string {
  return value.replace(PLACEHOLDER, (_, name: string) => {
    if (name.toLowerCase() === "dn") return entry.dn;
    const v = findAttr(entry, name)?.values[0];
    if (v === undefined) throw new Error(`Placeholder {{${name}}}: attribute missing`);
    return v;
  });
}

/**
 * Turn the generic bulk ops into concrete mods for one entry. Mods that would fail on
 * the server (adding an existing value, deleting a missing one) are skipped and noted,
 * so that a bulk run doesn't abort on entries already in the desired state.
 */
export function planForEntry(entry: LdapEntry, ops: BulkOp[]): EntryPlan {
  const plan: EntryPlan = { dn: entry.dn, mods: [], inverse: [], notes: [] };
  // Track the working state so that several ops on the same attribute compose correctly
  const state = new Map<string, { name: string; values: string[] }>();
  const current = (attr: string) => {
    const key = attr.toLowerCase();
    if (!state.has(key)) {
      const a = findAttr(entry, attr);
      state.set(key, { name: a?.name ?? attr, values: a ? [...a.values] : [] });
    }
    return state.get(key)!;
  };
  const touched = new Map<string, { name: string; original: string[] }>();

  try {
    for (const op of ops) {
      const attr = op.attr.trim();
      if (!attr) continue;
      const values = op.values.map((v) => expandTemplate(v, entry));
      const cur = current(attr);
      const has = (v: string) => cur.values.includes(v);
      if (!touched.has(attr.toLowerCase())) touched.set(attr.toLowerCase(), { name: cur.name, original: [...cur.values] });

      if (op.op === "ADD") {
        const fresh = [...new Set(values)].filter((v) => !has(v));
        const dupes = values.length - fresh.length;
        if (dupes > 0) plan.notes.push(`${attr}: ${dupes} value(s) already present`);
        if (fresh.length) {
          plan.mods.push({ op: "ADD", attr, values: fresh });
          cur.values.push(...fresh);
        }
      } else if (op.op === "REPLACE") {
        const next = [...new Set(values)];
        const same = next.length === cur.values.length && next.every(has);
        if (same) plan.notes.push(`${attr}: already has these values`);
        else {
          plan.mods.push({ op: "REPLACE", attr, values: next });
          cur.values = next;
        }
      } else {
        if (cur.values.length === 0) {
          plan.notes.push(`${attr}: not present`);
        } else if (values.length === 0) {
          plan.mods.push({ op: "DELETE", attr, values: [] });
          cur.values = [];
        } else {
          const present = values.filter(has);
          if (present.length < values.length) plan.notes.push(`${attr}: ${values.length - present.length} value(s) not present`);
          if (present.length) {
            plan.mods.push({ op: "DELETE", attr, values: present });
            cur.values = cur.values.filter((v) => !present.includes(v));
          }
        }
      }
    }
  } catch (e) {
    return { dn: entry.dn, mods: [], inverse: [], notes: [], error: e instanceof Error ? e.message : String(e) };
  }

  const modded = new Set(plan.mods.map((m) => m.attr.toLowerCase()));
  for (const [key, t] of touched) {
    if (modded.has(key)) plan.inverse.push({ op: "REPLACE", attr: t.name, values: t.original });
  }
  return plan;
}

// ─── LDIF preview ────────────────────────────────────────────────────────────

const SAFE_STRING = /^[\x01-\x09\x0b-\x0c\x0e-\x1f\x21-\x39\x3b\x3d-\x7f][\x01-\x09\x0b-\x0c\x0e-\x7f]*$/;

function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** `attr: value` or `attr:: base64` per RFC 2849 */
export function ldifLine(attr: string, value: string): string {
  if (value === "") return `${attr}:`;
  if (SAFE_STRING.test(value) && !value.endsWith(" ")) return `${attr}: ${value}`;
  return `${attr}:: ${b64(value)}`;
}

/** Render a `changetype: modify` LDIF record. Values of sensitive attributes are masked. */
export function modsToLdif(dn: string, mods: LdapMod[], mask: (attr: string) => boolean = () => false): string {
  const lines = [ldifLine("dn", dn), "changetype: modify"];
  for (const m of mods) {
    lines.push(`${m.op.toLowerCase()}: ${m.attr}`);
    for (const v of m.values) lines.push(mask(m.attr) ? `${m.attr}: ********` : ldifLine(m.attr, v));
    lines.push("-");
  }
  return lines.join("\n");
}
