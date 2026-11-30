import { describe, it, expect } from "vitest";
import { inverseMod } from "../undoInverse";

describe("inverseMod", () => {
  it("inverts value-level ADD/DELETE", () => {
    expect(inverseMod({ op: "ADD", attr: "member", values: ["uid=b"] }, ["uid=a"]))
      .toEqual({ op: "DELETE", attr: "member", values: ["uid=b"] });
    expect(inverseMod({ op: "DELETE", attr: "member", values: ["UID=A"] }, ["uid=a", "uid=b"]))
      .toEqual({ op: "ADD", attr: "member", values: ["UID=A"] });
  });
  it("falls back to REPLACE with previous values", () => {
    expect(inverseMod({ op: "REPLACE", attr: "cn", values: ["x"] }, ["y"]))
      .toEqual({ op: "REPLACE", attr: "cn", values: ["y"] });
    expect(inverseMod({ op: "DELETE", attr: "mail", values: [] }, ["a@b"]))
      .toEqual({ op: "REPLACE", attr: "mail", values: ["a@b"] });
  });
});
