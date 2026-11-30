import { describe, it, expect } from "vitest";
import { planForEntry, expandTemplate, modsToLdif, ldifLine } from "../bulkModify";
import type { LdapEntry } from "../../types";

const entry = (dn: string, attrs: Record<string, string[]>): LdapEntry => ({
  dn,
  attributes: Object.entries(attrs).map(([name, values]) => ({ name, values, isOperational: false })),
} as LdapEntry);

const john = entry("uid=john,ou=people,dc=x", {
  objectClass: ["inetOrgPerson"],
  uid: ["john"],
  mail: ["john@x"],
  description: ["a", "b"],
});

describe("bulkModify", () => {
  it("adds only missing values and builds a REPLACE inverse", () => {
    const p = planForEntry(john, [{ op: "ADD", attr: "mail", values: ["john@x", "j@x"] }]);
    expect(p.mods).toEqual([{ op: "ADD", attr: "mail", values: ["j@x"] }]);
    expect(p.inverse).toEqual([{ op: "REPLACE", attr: "mail", values: ["john@x"] }]);
    expect(p.notes[0]).toMatch(/already present/);
  });

  it("skips no-op replace and missing deletes", () => {
    const p = planForEntry(john, [
      { op: "REPLACE", attr: "Description", values: ["b", "a"] },
      { op: "DELETE", attr: "telephoneNumber", values: [] },
      { op: "DELETE", attr: "description", values: ["zzz"] },
    ]);
    expect(p.mods).toEqual([]);
    expect(p.inverse).toEqual([]);
    expect(p.notes).toHaveLength(3);
  });

  it("deletes a whole attribute or individual values", () => {
    expect(planForEntry(john, [{ op: "DELETE", attr: "mail", values: [] }]).mods)
      .toEqual([{ op: "DELETE", attr: "mail", values: [] }]);
    const p = planForEntry(john, [{ op: "DELETE", attr: "description", values: ["a", "x"] }]);
    expect(p.mods).toEqual([{ op: "DELETE", attr: "description", values: ["a"] }]);
    expect(p.inverse).toEqual([{ op: "REPLACE", attr: "description", values: ["a", "b"] }]);
  });

  it("composes several ops on the same attribute", () => {
    const p = planForEntry(john, [
      { op: "DELETE", attr: "mail", values: [] },
      { op: "ADD", attr: "mail", values: ["new@x"] },
    ]);
    expect(p.mods).toHaveLength(2);
    expect(p.inverse).toEqual([{ op: "REPLACE", attr: "mail", values: ["john@x"] }]);
  });

  it("inverse for a new attribute is REPLACE with no values", () => {
    const p = planForEntry(john, [{ op: "ADD", attr: "title", values: ["Dev"] }]);
    expect(p.inverse).toEqual([{ op: "REPLACE", attr: "title", values: [] }]);
  });

  it("expands placeholders per entry", () => {
    expect(expandTemplate("{{uid}}@corp.example", john)).toBe("john@corp.example");
    expect(expandTemplate("{{ dn }}", john)).toBe(john.dn);
    const p = planForEntry(john, [{ op: "REPLACE", attr: "mail", values: ["{{sn}}@x"] }]);
    expect(p.error).toMatch(/sn/);
    expect(p.mods).toEqual([]);
  });

  it("renders LDIF with base64 for unsafe values and masking", () => {
    expect(ldifLine("cn", "Øyvind")).toBe("cn:: w5h5dmluZA==");
    expect(ldifLine("cn", " lead")).toMatch(/^cn:: /);
    expect(ldifLine("cn", "plain")).toBe("cn: plain");
    const ldif = modsToLdif("uid=a,dc=x", [
      { op: "REPLACE", attr: "userPassword", values: ["secret"] },
      { op: "DELETE", attr: "mail", values: [] },
    ], (a) => a === "userPassword");
    expect(ldif).toBe(
      "dn: uid=a,dc=x\nchangetype: modify\nreplace: userPassword\nuserPassword: ********\n-\ndelete: mail\n-",
    );
  });
});
