import { describe, it, expect } from "vitest";
import { toGeneralizedTime, timeKey, processPoll, mergeChanges, changeAttr } from "../liveWatch";
import type { LdapEntry } from "../../types";

const e = (dn: string, ts: string): LdapEntry =>
  ({ dn, attributes: [{ name: "modifyTimestamp", values: [ts], isOperational: true }] });

describe("liveWatch", () => {
  it("formats and normalises generalized time", () => {
    expect(toGeneralizedTime(new Date(Date.UTC(2024, 0, 2, 3, 4, 5)))).toBe("20240102030405Z");
    expect(timeKey("20240102030405.0Z")).toBe("20240102030405");
    expect(timeKey("garbage")).toBeNull();
  });

  it("baselines silently, then reports advances only", () => {
    const seen = new Map<string, string>();
    let r = processPoll([e("cn=a", "20240101000000Z"), e("cn=b", "20240101000005Z")], "modifyTimestamp", seen, "20231231000000Z", true);
    expect(r.changes).toEqual([]);
    expect(r.watermark).toBe("20240101000005Z");
    // Same boundary entry is returned again (>=) — not a change.
    r = processPoll([e("cn=b", "20240101000005Z"), e("CN=A", "20240101000009Z"), e("cn=c", "20240101000007Z")],
      "modifyTimestamp", seen, r.watermark);
    expect(r.changes.map((c) => c.dn)).toEqual(["CN=A", "cn=c"]);
    expect(r.watermark).toBe("20240101000009Z");
  });

  it("merges newest first and dedupes by DN", () => {
    const l = mergeChanges([{ dn: "cn=a", ts: "1", at: 1 }], [{ dn: "CN=A", ts: "2", at: 2 }, { dn: "cn=b", ts: "3", at: 3 }]);
    expect(l.map((c) => c.dn)).toEqual(["cn=b", "CN=A"]);
  });

  it("picks whenChanged for AD", () => {
    expect(changeAttr({ supportedControls: ["1.2.840.113556.1.4.417"] } as never)).toBe("whenChanged");
    expect(changeAttr(null)).toBe("modifyTimestamp");
  });
});
