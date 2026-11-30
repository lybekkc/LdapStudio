import { describe, it, expect } from "vitest";
import { sortEntries } from "../searchSort";
import type { LdapEntry } from "../../types";

const e = (dn: string, cn?: string): LdapEntry => ({
  dn,
  attributes: cn === undefined ? [] : [{ name: "cn", values: [cn], isOperational: false }],
});

describe("sortEntries", () => {
  const list = [e("cn=b", "user10"), e("cn=a", "User2"), e("cn=x"), e("cn=c", "user1")];

  it("sorts numerically and case-insensitively", () => {
    expect(sortEntries(list, { attr: "CN", desc: false }).map((x) => x.dn))
      .toEqual(["cn=c", "cn=a", "cn=b", "cn=x"]);
  });

  it("puts missing values last when descending", () => {
    expect(sortEntries(list, { attr: "cn", desc: true }).map((x) => x.dn))
      .toEqual(["cn=b", "cn=a", "cn=c", "cn=x"]);
  });

  it("sorts by dn", () => {
    expect(sortEntries(list, { attr: "dn", desc: false })[0].dn).toBe("cn=a");
  });
});
