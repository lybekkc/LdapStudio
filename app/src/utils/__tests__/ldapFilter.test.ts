import { describe, it, expect } from "vitest";
import {
  parseFilter, toFilterString, escapeValue, unescapeValue, validateFilter,
  emptyGroup, emptyCondition, updateNode, type Condition, type Group,
} from "../ldapFilter";

const roundTrip = (f: string) => toFilterString(parseFilter(f));

describe("ldapFilter", () => {
  it.each([
    "(cn=John)",
    "(cn=*)",
    "(cn=*oh*)",
    "(cn=Jo*)",
    "(cn=*hn)",
    "(cn=J*h*n)",
    "(uidNumber>=1000)",
    "(uidNumber<=2000)",
    "(cn~=jon)",
    "(&(objectClass=person)(cn=*))",
    "(|(uid=a)(uid=b)(uid=c))",
    "(!(cn=x))",
    "(&(objectClass=user)(!(|(cn=a)(cn=b))))",
    "(member:1.2.840.113556.1.4.1941:=cn=x,dc=y)",
    "(cn=a\\28b\\29)",
  ])("round-trips %s", (f) => {
    expect(roundTrip(f)).toBe(f);
  });

  it("classifies substring forms", () => {
    const ops = ["(cn=*a*)", "(cn=a*)", "(cn=*a)", "(cn=a*b)"].map(
      (f) => (parseFilter(f).children[0] as Condition).op,
    );
    expect(ops).toEqual(["contains", "startsWith", "endsWith", "wildcard"]);
  });

  it("parses NOT of a group into a negated group", () => {
    const g = parseFilter("(!(&(a=1)(b=2)))");
    expect(g.negate).toBe(true);
    expect(g.logic).toBe("and");
    expect(g.children).toHaveLength(2);
  });

  it("accepts a bare attr=value", () => {
    expect(roundTrip("cn=x")).toBe("(cn=x)");
  });

  it("escapes special characters in values", () => {
    expect(escapeValue("a*(b)\\")).toBe("a\\2a\\28b\\29\\5c");
    expect(unescapeValue("a\\2a\\28b\\29\\5c")).toBe("a*(b)\\");
    expect(unescapeValue("\\c3\\b8l")).toBe("øl");
    const g = emptyGroup("and", [emptyCondition("cn", "contains", "a*b")]);
    expect(toFilterString(g)).toBe("(cn=*a\\2ab*)");
  });

  it("skips incomplete conditions and collapses single-child groups", () => {
    const g: Group = emptyGroup("or", [
      emptyCondition("cn", "equals", "x"),
      emptyCondition("", "equals", ""),
      emptyCondition("sn", "equals", ""),
    ]);
    expect(toFilterString(g)).toBe("(cn=x)");
    expect(toFilterString(emptyGroup())).toBe("");
  });

  it("reports parse errors", () => {
    expect(validateFilter("(cn=x")).toMatch(/Missing/);
    expect(validateFilter("(&)")).toMatch(/Empty/);
    expect(validateFilter("(cn=x))")).toMatch(/trailing/);
    expect(validateFilter("(&(cn=x)(sn=y))")).toBeNull();
  });

  it("updates and removes nodes immutably", () => {
    const g = parseFilter("(&(cn=a)(sn=b))");
    const [a, b] = g.children;
    const g2 = updateNode(g, a.id, (n) => ({ ...(n as Condition), value: "z" }));
    expect(toFilterString(g2)).toBe("(&(cn=z)(sn=b))");
    expect(toFilterString(g)).toBe("(&(cn=a)(sn=b))");
    expect(toFilterString(updateNode(g2, b.id, () => null))).toBe("(cn=z)");
  });
});
