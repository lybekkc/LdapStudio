import { describe, expect, it } from "vitest";
import { collectOcAttrs } from "../schema";
import type { ObjectClass, SchemaInfo } from "../../types";

const oc = (name: string, superior: string[], must: string[], may: string[], names = [name]) =>
  ({ name, names, superior, mustAttrs: must, mayAttrs: may }) as unknown as ObjectClass;

const schema = {
  objectClasses: [
    oc("top", [], ["objectClass"], []),
    oc("person", ["top"], ["sn", "cn"], ["description"]),
    oc("organizationalPerson", ["person"], [], ["title"]),
    oc("inetOrgPerson", ["organizationalPerson"], [], ["mail"]),
    oc("loop", ["loop"], ["x"], []),
  ],
} as unknown as SchemaInfo;

describe("collectOcAttrs", () => {
  it("walks the superior chain case-insensitively", () => {
    const { must, may } = collectOcAttrs(["INETORGPERSON"], schema);
    expect([...must].sort()).toEqual(["cn", "sn"]);
    expect([...may].sort()).toEqual(["description", "mail", "title"]);
  });

  it("handles cycles and unknown classes", () => {
    expect([...collectOcAttrs(["loop", "nope"], schema).must]).toEqual(["x"]);
  });
});
