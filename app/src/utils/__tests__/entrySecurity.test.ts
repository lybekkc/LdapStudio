import { describe, it, expect } from "vitest";
import {
  analyzeAccount, parseAci, parseOlcAccess, parseFileTime, parseGeneralizedTime, lifecycleFacts,
} from "../entrySecurity";
import type { LdapEntry } from "../../types";

const entry = (attrs: Record<string, string[]>): LdapEntry => ({
  dn: "uid=a,dc=x",
  attributes: Object.entries(attrs).map(([name, values]) => ({ name, values, isOperational: false })),
} as LdapEntry);

describe("time parsing", () => {
  it("parses generalized time variants", () => {
    expect(parseGeneralizedTime("20240102030405Z")?.toISOString()).toBe("2024-01-02T03:04:05.000Z");
    expect(parseGeneralizedTime("20240102030405.0Z")?.toISOString()).toBe("2024-01-02T03:04:05.000Z");
    expect(parseGeneralizedTime("20240102030405+0100")?.toISOString()).toBe("2024-01-02T02:04:05.000Z");
    expect(parseGeneralizedTime("hello")).toBeNull();
  });
  it("parses AD filetime", () => {
    expect(parseFileTime("116444736000000000")?.toISOString()).toBe("1970-01-01T00:00:00.000Z");
    expect(parseFileTime("0")).toBeNull();
    expect(parseFileTime("9223372036854775807")).toBeNull();
  });
});

describe("analyzeAccount", () => {
  it("returns null without policy attributes", () => {
    expect(analyzeAccount(entry({ cn: ["x"] }))).toBeNull();
  });

  it("OpenLDAP: locked account offers unlock removing lock + failures", () => {
    const s = analyzeAccount(entry({
      pwdAccountLockedTime: ["000001010000Z"],
      pwdFailureTime: ["20240101000000Z", "20240102000000Z"],
      pwdChangedTime: ["20230101000000Z"],
    }))!;
    expect(s.kind).toBe("openldap");
    expect(s.locked).toBe(true);
    expect(s.lockInfo).toMatch(/permanent/);
    const unlock = s.actions.find((a) => a.id === "unlock")!;
    expect(unlock.mods.map((m) => m.attr)).toEqual(["pwdAccountLockedTime", "pwdFailureTime"]);
    expect(s.facts.find((f) => f.attr === "pwdFailureTime")?.date?.toISOString()).toBe("2024-01-02T00:00:00.000Z");
  });

  it("OpenLDAP: unlocked account offers lock and force change", () => {
    const s = analyzeAccount(entry({ pwdChangedTime: ["20230101000000Z"] }))!;
    expect(s.actions.map((a) => a.id)).toEqual(["lock", "force-change"]);
  });

  it("389-DS: lock in the future is locked, in the past is not", () => {
    const now = new Date("2024-06-01T00:00:00Z");
    const locked = analyzeAccount(entry({ accountUnlockTime: ["20240601010000Z"], passwordRetryCount: ["5"] }), now)!;
    expect(locked.kind).toBe("389ds");
    expect(locked.locked).toBe(true);
    expect(locked.actions[0].mods).toEqual([
      { op: "REPLACE", attr: "passwordRetryCount", values: ["0"] },
      { op: "DELETE", attr: "accountUnlockTime", values: [] },
    ]);
    const old = analyzeAccount(entry({ accountUnlockTime: ["20240501000000Z"] }), now)!;
    expect(old.locked).toBe(false);
    const disabled = analyzeAccount(entry({ nsAccountLock: ["true"] }), now)!;
    expect(disabled.disabled).toBe(true);
    expect(disabled.actions.map((a) => a.id)).toContain("enable");
  });

  it("AD: decodes userAccountControl and toggles disable bit", () => {
    const s = analyzeAccount(entry({ userAccountControl: ["514"], pwdLastSet: ["0"], lockoutTime: ["133000000000000000"] }))!;
    expect(s.kind).toBe("ad");
    expect(s.disabled).toBe(true);
    expect(s.locked).toBe(true);
    expect(s.mustChangePassword).toBe(true);
    expect(s.actions.find((a) => a.id === "enable")!.mods[0].values).toEqual(["512"]);
    expect(s.actions.find((a) => a.id === "unlock")!.mods[0]).toEqual({ op: "REPLACE", attr: "lockoutTime", values: ["0"] });
    expect(s.actions.some((a) => a.id === "force-change")).toBe(false);
  });
});

describe("access control parsing", () => {
  it("parses a 389-DS aci", () => {
    const a = parseAci(
      '(targetattr="userPassword || telephoneNumber")(targetfilter="(objectClass=person)")' +
      '(version 3.0; acl "Self write"; allow (write,compare) userdn="ldap:///self"; deny (read) userdn="ldap:///anyone";)',
    )!;
    expect(a.name).toBe("Self write");
    expect(a.targets).toEqual([
      'targetattr = "userPassword || telephoneNumber"',
      'targetfilter = "(objectClass=person)"',
    ]);
    expect(a.rules).toEqual([
      { allow: true, rights: ["write", "compare"], subject: 'userdn="ldap:///self"' },
      { allow: false, rights: ["read"], subject: 'userdn="ldap:///anyone"' },
    ]);
    expect(parseAci("garbage")).toBeNull();
  });

  it("parses olcAccess", () => {
    const p = parseOlcAccess('{0}to attrs=userPassword by self write by dn.base="cn=Admin Group,dc=x" read by anonymous auth by * none')!;
    expect(p.index).toBe(0);
    expect(p.what).toBe("attrs=userPassword");
    expect(p.by).toEqual([
      { who: "self", access: "write" },
      { who: 'dn.base="cn=Admin Group,dc=x"', access: "read" },
      { who: "anonymous", access: "auth" },
      { who: "*", access: "none" },
    ]);
    expect(parseOlcAccess("to * by * read break")!.by[0]).toEqual({ who: "*", access: "read break" });
  });
});

describe("lifecycleFacts", () => {
  it("prefers the first matching label and parses timestamps", () => {
    const f = lifecycleFacts(entry({ createTimestamp: ["20240101000000Z"], whenCreated: ["20200101000000.0Z"], creatorsName: ["cn=admin"] }));
    expect(f.map((x) => x.label)).toEqual(["Created", "Created by"]);
    expect(f[0].date?.getUTCFullYear()).toBe(2024);
    expect(f[1].isDn).toBe(true);
  });
});
