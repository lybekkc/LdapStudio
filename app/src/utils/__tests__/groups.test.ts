import { describe, it, expect } from "vitest";
import {
  groupKind, membershipFilter, groupSearchFilter, memberValue, rdnValue, expandNested, sameDn,
} from "../groups";
import type { LdapEntry } from "../../types";

const entry = (dn: string, attrs: Record<string, string[]>): LdapEntry =>
  ({ dn, attributes: Object.entries(attrs).map(([name, values]) => ({ name, values, isOperational: false })) });

describe("groups", () => {
  it("classifies group types", () => {
    expect(groupKind(entry("cn=g", { objectClass: ["top", "groupOfNames"] }))?.attr).toBe("member");
    expect(groupKind(entry("cn=g", { objectClass: ["groupOfUniqueNames"] }))?.attr).toBe("uniqueMember");
    expect(groupKind(entry("cn=g", { objectClass: ["posixGroup"] }))).toMatchObject({ attr: "memberUid", dnValued: false });
    // rfc2307bis: posixGroup + groupOfNames → DN-valued member
    expect(groupKind(entry("cn=g", { objectClass: ["posixGroup", "groupOfNames"] }))?.attr).toBe("member");
    expect(groupKind(entry("cn=g", { objectClass: ["top", "group"] }))?.required).toBe(false);
    expect(groupKind(entry("uid=u", { objectClass: ["inetOrgPerson"] }))).toBeNull();
  });

  it("escapes filter values", () => {
    expect(membershipFilter("cn=a (x),dc=o", "a*")).toBe(
      "(|(member=cn=a \\28x\\29,dc=o)(uniqueMember=cn=a \\28x\\29,dc=o)(memberUid=a\\2a))");
    expect(groupSearchFilter("adm")).toContain("(cn=*adm*)");
  });

  it("picks the right member value", () => {
    const u = entry("uid=ada,ou=p", { uid: ["ada"] });
    expect(memberValue({ attr: "member", dnValued: true, required: true, dynamic: false }, u)).toBe("uid=ada,ou=p");
    expect(memberValue({ attr: "memberUid", dnValued: false, required: false, dynamic: false }, u)).toBe("ada");
  });

  it("parses RDN values and compares DNs loosely", () => {
    expect(rdnValue("cn=Smith\\, John,ou=p")).toBe("Smith, John");
    expect(sameDn("CN=a, DC=x", "cn=a,dc=x")).toBe(true);
  });

  it("expands nested groups and survives cycles", async () => {
    const dir: Record<string, LdapEntry> = {
      "cn=a": entry("cn=a", { objectClass: ["groupOfNames"], member: ["cn=b", "uid=u1"] }),
      "cn=b": entry("cn=b", { objectClass: ["groupOfNames"], member: ["cn=a", "uid=u2", "uid=u1"] }),
      "uid=u1": entry("uid=u1", { objectClass: ["person"] }),
      "uid=u2": entry("uid=u2", { objectClass: ["person"] }),
    };
    let calls = 0;
    const r = await expandNested("cn=a", async (dn) => { calls++; return dir[dn] ?? null; });
    expect(r.groups).toEqual(["cn=b"]);
    expect(r.users.sort()).toEqual(["uid=u1", "uid=u2"]);
    expect(r.truncated).toBe(false);
    expect(calls).toBe(4); // each entry fetched once
  });
});
