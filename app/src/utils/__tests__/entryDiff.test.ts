import { describe, expect, it } from "vitest";
import { diffEntries, isApplicable, mapDnToBase, modsToMatchRemote, rdnAttributes } from "../entryDiff";
import type { LdapEntry } from "../../types";

const a = (name: string, values: string[], isOperational = false) => ({ name, values, isOperational });

const local: LdapEntry = {
  dn: "cn=Alice,ou=people,dc=test",
  attributes: [
    a("objectClass", ["top", "inetOrgPerson"]),
    a("cn", ["Alice"]),
    a("mail", ["a@x", "b@x"]),
    a("description", ["local only"]),
    a("entryUUID", ["1"], true),
  ],
};
const remote: LdapEntry = {
  dn: "cn=Alice,ou=people,dc=prod",
  attributes: [
    a("objectclass", ["inetorgperson", "TOP"]),
    a("cn", ["Alice", "Ali"]),
    a("mail", ["b@x", "a@x"]),
    a("telephoneNumber", ["123"]),
    a("entryUUID", ["2"], true),
  ],
};

describe("diffEntries", () => {
  const diffs = diffEntries(local, remote);
  const by = (n: string) => diffs.find((d) => d.name.toLowerCase() === n.toLowerCase())!;

  it("classifies attributes", () => {
    expect(by("objectClass").status).toBe("equal");
    expect(by("mail").status).toBe("equal");
    expect(by("cn").status).toBe("changed");
    expect(by("description").status).toBe("onlyLocal");
    expect(by("telephoneNumber").status).toBe("onlyRemote");
    expect(by("entryUUID").status).toBe("changed");
  });

  it("protects RDN and operational attributes", () => {
    expect(by("cn").isRdn).toBe(true);
    expect(isApplicable(by("cn"))).toBe(false);
    expect(isApplicable(by("entryUUID"))).toBe(false);
    expect(isApplicable(by("mail"))).toBe(false);
    expect(isApplicable(by("description"))).toBe(true);
  });

  it("builds mods only for selected, applicable rows", () => {
    const sel = new Set(["cn", "description", "telephoneNumber", "entryUUID"]);
    expect(modsToMatchRemote(diffs, sel)).toEqual([
      { op: "DELETE", attr: "description", values: [] },
      { op: "ADD", attr: "telephoneNumber", values: ["123"] },
    ]);
  });
});

describe("rdnAttributes", () => {
  it("handles multi-valued and escaped RDNs", () => {
    expect([...rdnAttributes("cn=A+uid=a,dc=x")]).toEqual(["cn", "uid"]);
    expect([...rdnAttributes("cn=Smith\\, John,dc=x")]).toEqual(["cn"]);
  });
});

describe("mapDnToBase", () => {
  it("re-roots DNs under the remote base", () => {
    expect(mapDnToBase("cn=A,ou=p,dc=test", "dc=test", "dc=prod")).toBe("cn=A,ou=p,dc=prod");
    expect(mapDnToBase("dc=test", "DC=test", "dc=prod")).toBe("dc=prod");
    expect(mapDnToBase("cn=A,dc=other", "dc=test", "dc=prod")).toBe("cn=A,dc=other");
    expect(mapDnToBase("cn=A,dc=test", null, "dc=prod")).toBe("cn=A,dc=test");
  });
});
