import { describe, expect, it } from "vitest";
import { compareCsns, counterRates, formatDuration, monitorMetrics, oidName, parseCsn } from "../serverStatus";
import type { LdapEntry } from "../../types";

const e = (dn: string, attrs: Record<string, string>): LdapEntry => ({
  dn,
  attributes: Object.entries(attrs).map(([name, v]) => ({ name, values: [v], isOperational: false })),
});

describe("serverStatus", () => {
  it("parses CSNs", () => {
    const c = parseCsn("20240102030405.123456Z#000000#001#000000")!;
    expect(c.sid).toBe("001");
    expect(new Date(c.time).toISOString()).toBe("2024-01-02T03:04:05.123Z");
    expect(parseCsn("garbage")).toBeNull();
  });

  it("compares CSNs per SID across servers", () => {
    const rows = compareCsns([
      { label: "a", values: ["20240101000010.000000Z#000000#001#000000", "20240101000000.000000Z#000000#002#000000"] },
      { label: "b", values: ["20240101000000.000000Z#000000#001#000000"] },
    ]);
    expect(rows.map((r) => r.sid)).toEqual(["001", "002"]);
    expect(rows[0].newest - rows[0].byServer.b!.time).toBe(10_000);
    expect(rows[1].byServer.b).toBeUndefined();
  });

  it("formats durations", () => {
    expect(formatDuration(4200)).toBe("4.2 s");
    expect(formatDuration(12 * 60_000)).toBe("12 min");
    expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000)).toBe("3 d 4 h");
  });

  it("extracts OpenLDAP monitor metrics and rates", () => {
    const sample = (n: string) => [
      e("cn=Monitor", { monitoredInfo: "OpenLDAP 2.6" }),
      e("cn=Total,cn=Connections,cn=Monitor", { monitorCounter: n }),
      e("cn=Uptime,cn=Time,cn=Monitor", { monitoredInfo: "90" }),
    ];
    const a = monitorMetrics(sample("100"));
    expect(a.find((m) => m.key === "version")?.value).toBe("OpenLDAP 2.6");
    expect(a.find((m) => m.key === "uptime")?.value).toBe("2 min");
    const b = monitorMetrics(sample("110"));
    expect(counterRates(a, b, 2000).connTotal).toBe(5);
  });

  it("falls back to flat 389-DS monitor", () => {
    const m = monitorMetrics([e("cn=monitor", { currentconnections: "3", opsinitiated: "50" })]);
    expect(m.map((x) => x.key)).toEqual(["connCurrent", "opsInit"]);
  });

  it("names known OIDs", () => {
    expect(oidName("1.2.840.113556.1.4.319")).toMatch(/Paged/);
    expect(oidName("1.2.3")).toBeNull();
  });
});
