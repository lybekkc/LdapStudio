import type { LdapEntry } from "../types";

/** Well-known LDAP extension / control / feature OIDs → human-readable names. */
export const KNOWN_OIDS: Record<string, string> = {
  "1.3.6.1.4.1.4203.1.11.1": "Password Modify (RFC 3062)",
  "1.3.6.1.4.1.4203.1.11.3": "Who am I? (RFC 4532)",
  "1.3.6.1.4.1.1466.20037": "StartTLS (RFC 4511)",
  "1.3.6.1.1.8": "Cancel (RFC 3909)",
  "1.3.6.1.1.21.1": "Start Transaction (RFC 5805)",
  "1.3.6.1.1.21.3": "End Transaction (RFC 5805)",
  "1.3.6.1.4.1.1466.101.119.1": "Dynamic Refresh (RFC 2589)",
  "1.3.6.1.4.1.4203.1.11.2": "Cancel (draft)",
  "1.2.840.113556.1.4.319": "Paged Results (RFC 2696)",
  "1.2.840.113556.1.4.473": "Server-side Sort (RFC 2891)",
  "1.2.840.113556.1.4.474": "Sort Response (RFC 2891)",
  "2.16.840.1.113730.3.4.9": "Virtual List View",
  "2.16.840.1.113730.3.4.2": "ManageDsaIT (RFC 3296)",
  "2.16.840.1.113730.3.4.18": "Proxied Authorization (RFC 4370)",
  "2.16.840.1.113730.3.4.3": "Persistent Search",
  "2.16.840.1.113730.3.4.7": "Entry Change Notification",
  "1.3.6.1.4.1.42.2.27.8.5.1": "Password Policy (draft)",
  "1.3.6.1.4.1.4203.1.9.1.1": "Sync Request (RFC 4533)",
  "1.3.6.1.4.1.4203.1.10.1": "Subentries (RFC 3672)",
  "1.3.6.1.4.1.4203.666.5.12": "Relax Rules",
  "1.3.6.1.1.12": "Assertion (RFC 4528)",
  "1.3.6.1.1.13.1": "Pre-Read (RFC 4527)",
  "1.3.6.1.1.13.2": "Post-Read (RFC 4527)",
  "1.3.6.1.1.22": "Don't Use Copy (RFC 6171)",
  "1.2.826.0.1.3344810.2.3": "Matched Values (RFC 3876)",
  "1.2.840.113556.1.4.417": "Show Deleted (AD)",
  "1.2.840.113556.1.4.528": "Notification (AD)",
  "1.2.840.113556.1.4.529": "Extended DN (AD)",
  "1.2.840.113556.1.4.801": "SD Flags (AD)",
  "1.2.840.113556.1.4.805": "Tree Delete (AD)",
  "1.2.840.113556.1.4.841": "DirSync (AD)",
  "1.2.840.113556.1.4.1339": "Domain Scope (AD)",
  "1.2.840.113556.1.4.1340": "Search Options (AD)",
  "1.2.840.113556.1.4.1413": "Permissive Modify (AD)",
  "1.2.840.113556.1.4.1781": "Fast Concurrent Bind (AD)",
  "1.2.840.113556.1.4.2026": "Input DN (AD)",
  "1.2.840.113556.1.4.2064": "Show Recycled (AD)",
  "1.2.840.113556.1.4.2065": "Show Deactivated Link (AD)",
  "1.3.6.1.4.1.26027.1.5.2": "Replication Repair (OpenDJ)",
  "2.16.840.1.113730.3.5.3": "Start Replication Request (389-DS)",
  "1.3.6.1.4.1.1466.20036": "Notice of Disconnection",
};

export const oidName = (oid: string) => KNOWN_OIDS[oid] ?? null;

// ─── contextCSN (OpenLDAP syncrepl) ───────────────────────────────────────────

export interface Csn {
  raw: string;
  /** Milliseconds since epoch (µs precision dropped) */
  time: number;
  /** Server ID (hex, as written in the CSN) */
  sid: string;
}

/** Parse `YYYYmmddHHMMSS.ffffffZ#count#sid#mod`. */
export function parseCsn(raw: string): Csn | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.(\d+))?Z#[0-9a-f]+#([0-9a-f]+)#[0-9a-f]+$/i.exec(raw.trim());
  if (!m) return null;
  const ms = m[7] ? Number(m[7].slice(0, 3).padEnd(3, "0")) : 0;
  const time = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], ms);
  return { raw, time, sid: m[8].toLowerCase() };
}

export interface CsnRow {
  sid: string;
  /** server label → CSN (missing if that server has no CSN for this SID) */
  byServer: Record<string, Csn | undefined>;
  newest: number;
}

/** Group contextCSN values from several servers by SID and find the newest per SID. */
export function compareCsns(servers: { label: string; values: string[] }[]): CsnRow[] {
  const rows = new Map<string, CsnRow>();
  for (const s of servers) {
    for (const v of s.values) {
      const c = parseCsn(v);
      if (!c) continue;
      const row = rows.get(c.sid) ?? { sid: c.sid, byServer: {}, newest: 0 };
      row.byServer[s.label] = c;
      row.newest = Math.max(row.newest, c.time);
      rows.set(c.sid, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.sid.localeCompare(b.sid));
}

/** Human-friendly duration, e.g. "3 d 4 h", "12 min", "4.2 s". */
export function formatDuration(ms: number): string {
  const s = Math.abs(ms) / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
  const m = s / 60;
  if (m < 60) return `${Math.round(m)} min`;
  const h = m / 60;
  if (h < 48) return `${Math.floor(h)} h ${Math.round(m % 60)} min`;
  return `${Math.floor(h / 24)} d ${Math.round(h % 24)} h`;
}

// ─── cn=monitor ───────────────────────────────────────────────────────────────

export interface Metric {
  key: string;
  label: string;
  value: string;
  /** Present for cumulative counters, so a per-second rate can be derived between refreshes */
  counter?: number;
}

const attr = (e: LdapEntry | undefined, name: string) =>
  e?.attributes.find((a) => a.name.toLowerCase() === name.toLowerCase())?.values[0];

const num = (v: string | undefined) => (v !== undefined && /^\d+$/.test(v) ? Number(v) : undefined);

/**
 * Extract headline metrics from a `cn=monitor` subtree.
 * Supports OpenLDAP (back-monitor, one entry per metric) and 389-DS / OpenDJ
 * style flat entries. Unknown layouts yield an empty list — the raw table still shows everything.
 */
export function monitorMetrics(entries: LdapEntry[]): Metric[] {
  const byDn = new Map(entries.map((e) => [e.dn.toLowerCase().replace(/\s+/g, ""), e]));
  const get = (dn: string) => byDn.get(dn.toLowerCase());
  const out: Metric[] = [];
  const push = (key: string, label: string, v: string | undefined, counter = false) => {
    if (v === undefined) return;
    out.push({ key, label, value: v, counter: counter ? num(v) : undefined });
  };

  // OpenLDAP back-monitor
  push("version", "Version", attr(get("cn=monitor"), "monitoredInfo"));
  push("start", "Started", attr(get("cn=start,cn=time,cn=monitor"), "monitorTimestamp"));
  const up = num(attr(get("cn=uptime,cn=time,cn=monitor"), "monitoredInfo"));
  if (up !== undefined) push("uptime", "Uptime", formatDuration(up * 1000));
  push("connCurrent", "Current connections", attr(get("cn=current,cn=connections,cn=monitor"), "monitorCounter"));
  push("connTotal", "Total connections", attr(get("cn=total,cn=connections,cn=monitor"), "monitorCounter"), true);
  const ops = get("cn=operations,cn=monitor");
  push("opsInit", "Operations initiated", attr(ops, "monitorOpInitiated"), true);
  push("opsDone", "Operations completed", attr(ops, "monitorOpCompleted"), true);
  for (const op of ["Bind", "Search", "Modify", "Add", "Delete", "Modrdn", "Compare", "Extended"]) {
    push(`op${op}`, `${op} operations`, attr(get(`cn=${op},cn=operations,cn=monitor`), "monitorOpCompleted"), true);
  }
  push("entriesSent", "Entries sent", attr(get("cn=entries,cn=statistics,cn=monitor"), "monitorCounter"), true);
  push("bytesSent", "Bytes sent", attr(get("cn=bytes,cn=statistics,cn=monitor"), "monitorCounter"), true);
  push("threadsActive", "Active threads", attr(get("cn=active,cn=threads,cn=monitor"), "monitoredInfo"));
  push("waiters", "Read waiters", attr(get("cn=read,cn=waiters,cn=monitor"), "monitorCounter"));

  // 389-DS / OpenDJ / Oracle DSEE flat cn=monitor entry
  if (out.length === 0) {
    const m = get("cn=monitor");
    push("version", "Version", attr(m, "version"));
    push("start", "Started", attr(m, "starttime"));
    push("connCurrent", "Current connections", attr(m, "currentconnections"));
    push("connTotal", "Total connections", attr(m, "totalconnections"), true);
    push("opsInit", "Operations initiated", attr(m, "opsinitiated"), true);
    push("opsDone", "Operations completed", attr(m, "opscompleted"), true);
    push("entriesSent", "Entries sent", attr(m, "entriessent"), true);
    push("bytesSent", "Bytes sent", attr(m, "bytessent"), true);
    push("threads", "Threads", attr(m, "threads"));
  }
  return out;
}

/** Per-second rate for counter metrics between two samples. */
export function counterRates(prev: Metric[], next: Metric[], elapsedMs: number): Record<string, number> {
  if (elapsedMs <= 0) return {};
  const before = new Map(prev.map((m) => [m.key, m.counter]));
  const rates: Record<string, number> = {};
  for (const m of next) {
    const b = before.get(m.key);
    if (m.counter !== undefined && b !== undefined && m.counter >= b) {
      rates[m.key] = ((m.counter - b) * 1000) / elapsedMs;
    }
  }
  return rates;
}
