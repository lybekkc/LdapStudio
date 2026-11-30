import { describe, expect, it } from "vitest";
import { buildEditMap, computeMods, computeOcMods, parseGeneralizedTime } from "../../components/entry/entryHelpers";
import type { LdapAttribute } from "../../types";

const attrs: LdapAttribute[] = [
  { name: "objectClass", values: ["top", "person"], isOperational: false },
  { name: "cn", values: ["Alice"], isOperational: false },
  { name: "mail", values: ["a@x", "b@x"], isOperational: false },
  { name: "description", values: ["old"], isOperational: false },
];

describe("computeMods", () => {
  it("returns nothing when unchanged (value order ignored)", () => {
    const m = buildEditMap(attrs);
    m.set("mail", ["b@x", "a@x"]);
    expect(computeMods(attrs, m)).toEqual([]);
  });

  it("detects replace, delete and add", () => {
    const m = buildEditMap(attrs);
    m.set("cn", ["Alicia"]);
    m.delete("description");
    m.set("sn", ["Smith", " "]);
    expect(computeMods(attrs, m)).toEqual([
      { op: "REPLACE", attr: "cn", values: ["Alicia"] },
      { op: "DELETE", attr: "description", values: [] },
      { op: "ADD", attr: "sn", values: ["Smith"] },
    ]);
  });

  it("skips new attributes with only blank values", () => {
    const m = buildEditMap(attrs);
    m.set("sn", [""]);
    expect(computeMods(attrs, m)).toEqual([]);
  });
});

describe("computeOcMods", () => {
  it("is case-insensitive and emits add/delete", () => {
    expect(computeOcMods(["top", "person"], ["TOP", "inetOrgPerson"])).toEqual([
      { op: "ADD", attr: "objectClass", values: ["inetOrgPerson"] },
      { op: "DELETE", attr: "objectClass", values: ["person"] },
    ]);
  });
});

describe("parseGeneralizedTime", () => {
  it("parses UTC generalized time", () => {
    expect(parseGeneralizedTime("20240131235959Z")?.toISOString()).toBe("2024-01-31T23:59:59.000Z");
    expect(parseGeneralizedTime("not a date")).toBeNull();
  });
});
