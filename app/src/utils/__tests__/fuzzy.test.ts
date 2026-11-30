import { describe, it, expect } from "vitest";
import { fuzzyScore } from "../fuzzy";

describe("fuzzyScore", () => {
  it("rejects non-subsequences", () => {
    expect(fuzzyScore("xyz", "Search tab")).toBeNull();
  });
  it("accepts subsequences and empty queries", () => {
    expect(fuzzyScore("srch", "Search")).not.toBeNull();
    expect(fuzzyScore("", "anything")).toBe(0);
  });
  it("ranks substring and word-start matches higher", () => {
    const a = fuzzyScore("exp", "Export LDIF")!;
    const b = fuzzyScore("exp", "Show expired accounts")!;
    const c = fuzzyScore("el", "Export LDIF")!;
    const d = fuzzyScore("el", "Delete")!;
    expect(a).toBeGreaterThan(b);
    expect(fuzzyScore("ldif", "Import LDIF")!).toBeGreaterThan(c);
    expect(d).toBeGreaterThan(c);
  });
});
