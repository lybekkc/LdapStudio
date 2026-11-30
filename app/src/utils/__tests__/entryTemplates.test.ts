import { describe, it, expect } from "vitest";
import {
  BUILTIN_TEMPLATES, applyDerived, availableTemplates, validateAttrValue, templateFromForm,
} from "../entryTemplates";
import type { SchemaInfo } from "../../types";

const tpl = (id: string) => BUILTIN_TEMPLATES.find((t) => t.id === id)!;

describe("entry templates", () => {
  it("derives cn/uid from given name and surname, normalising non-ASCII", () => {
    const d = applyDerived(tpl("user-inetorgperson"), { givenName: "Kåre", sn: "Ødegård" }, new Set());
    expect(d.cn).toBe("Kåre Ødegård");
    expect(d.uid).toBe("kare.odegard");
  });

  it("posix: uid follows the name and homeDirectory follows uid", () => {
    const t = tpl("user-posix");
    expect(applyDerived(t, { givenName: "Ada", sn: "Lovelace", uid: "" }, new Set()).uid).toBe("alovelace");
    expect(applyDerived(t, { givenName: "Ada", sn: "Lovelace", uid: "ada" }, new Set(["uid"])).homeDirectory).toBe("/home/ada");
  });

  it("does not overwrite attributes the user edited", () => {
    const d = applyDerived(tpl("user-posix"), { givenName: "Ada", sn: "Lovelace", uid: "ada" }, new Set(["homeDirectory"]));
    expect(d.homeDirectory).toBeUndefined();
    expect(d.cn).toBe("Ada Lovelace");
  });

  it("hides templates whose objectClasses are missing from the schema", () => {
    const oc = (name: string) => ({ name, names: [name] });
    const schema = { objectClasses: ["top", "organizationalUnit", "groupOfNames"].map(oc) } as unknown as SchemaInfo;
    const ids = availableTemplates(BUILTIN_TEMPLATES, schema).map((t) => t.id);
    expect(ids).toEqual(["group-groupofnames", "ou"]);
  });

  it("validates common syntaxes", () => {
    expect(validateAttrValue("uidNumber", "12a")).toMatch(/integer/);
    expect(validateAttrValue("uidNumber", "1001")).toBeNull();
    expect(validateAttrValue("mail", "nope")).toMatch(/e-mail/);
    expect(validateAttrValue("member", "not a dn")).toMatch(/DN/);
    expect(validateAttrValue("member", "uid=a,ou=people,dc=example,dc=org")).toBeNull();
    expect(validateAttrValue("homeDirectory", "C:\\Users\\a")).toBeNull();
    expect(validateAttrValue("description", "")).toBeNull();
  });

  it("drops sensitive values when saving a template", () => {
    const t = templateFromForm("Mine", "uid", ["inetOrgPerson"],
      new Map([["uid", "x"], ["userPassword", "s3cret"], ["l", "Oslo"]]), (a) => a === "userPassword");
    expect(t.attrs).toEqual({ userPassword: "", l: "Oslo" });
  });
});
