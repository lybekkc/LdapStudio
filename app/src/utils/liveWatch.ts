import type { LdapEntry, ServerInfo } from "../types";

export interface LiveChange { dn: string; ts: string; at: number }

/** AD exposes `whenChanged`; everything else uses RFC 4512 `modifyTimestamp`. */
export const changeAttr = (info: ServerInfo | null | undefined): string =>
  info?.supportedControls?.some((o) => o === "1.2.840.113556.1.4.417" || o === "1.2.840.113556.1.4.801")
    ? "whenChanged" : "modifyTimestamp";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Date → GeneralizedTime in UTC (`YYYYMMDDHHMMSSZ`). */
export function toGeneralizedTime(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Normalise a GeneralizedTime (with optional fraction, e.g. AD's `.0Z`) to a comparable `YYYYMMDDHHMMSS` key. */
export function timeKey(gt: string): string | null {
  const m = /^(\d{14})(?:[.,]\d+)?Z$/i.exec(gt.trim());
  return m ? m[1] : null;
}

export const watchFilter = (attr: string, since: string) => `(${attr}>=${since})`;

/**
 * Compare a poll result against what we've seen. Returns the entries whose
 * timestamp advanced plus the new watermark (max timestamp seen, server clock).
 * `seen` is mutated. With `baseline`, nothing is reported (first poll).
 */
export function processPoll(
  entries: LdapEntry[], attr: string, seen: Map<string, string>, watermark: string, baseline = false,
): { changes: LiveChange[]; watermark: string } {
  const changes: LiveChange[] = [];
  let wm = watermark;
  const lower = attr.toLowerCase();
  for (const e of entries) {
    const raw = e.attributes.find((a) => a.name.toLowerCase() === lower)?.values[0];
    const key = raw ? timeKey(raw) : null;
    if (!raw || !key) continue;
    const dn = e.dn.toLowerCase();
    const prev = seen.get(dn);
    if (prev === undefined || key > prev) {
      seen.set(dn, key);
      if (!baseline && (prev !== undefined || key >= (timeKey(watermark) ?? ""))) {
        changes.push({ dn: e.dn, ts: raw, at: Date.now() });
      }
    }
    if (key > (timeKey(wm) ?? "")) wm = raw;
  }
  return { changes, watermark: wm };
}

/** Merge new changes into a list (newest first, one row per DN, capped). */
export function mergeChanges(list: LiveChange[], add: LiveChange[], cap = 200): LiveChange[] {
  if (!add.length) return list;
  const keys = new Set(add.map((c) => c.dn.toLowerCase()));
  return [...add.slice().reverse(), ...list.filter((c) => !keys.has(c.dn.toLowerCase()))].slice(0, cap);
}
