import { describe, expect, it } from "vitest";
import { buildSyncPlan, normDn, rebase, type SyncOptions } from "../subtreeSync";
import type { SubtreeEntry } from "../../types";

const e = (dn: string, attrs: Record<string, string[]>, binary: string[] = []): SubtreeEntry => ({
  dn,
  attributes: Object.entries(attrs).map(([name, values]) => ({ name, values, isOperational: name === "entryUUID" })),
  binaryAttributes: binary,
});

const opts = (o: Partial<SyncOptions> = {}): SyncOptions => ({
  sourceBase: "dc=a", targetBase: "dc=b", deleteExtraEntries: false, removeExtraAttrs: true,
  rewriteDnValues: true, ignoreAttrs: [], ...o,
});

describe("subtreeSync", () => {
  it("normalises and rebases DNs", () => {
    expect(normDn("CN=Foo , OU=x,DC=A")).toBe("cn=foo,ou=x,dc=a");
    expect(rebase("cn=x,ou=p,DC=A", "dc=a", "dc=b")).toBe("cn=x,ou=p,dc=b");
    expect(rebase("dc=a", "dc=a", "dc=b")).toBe("dc=b");
    expect(rebase("cn=x,dc=c", "dc=a", "dc=b")).toBeNull();
    expect(rebase("cn=a\\,b,dc=a", "dc=a", "dc=b")).toBe("cn=a\\,b,dc=b");
  });

  it("plans adds parents-first, modifies, and deletes children-first", () => {
    const source = [
      e("dc=a", { objectClass: ["domain"], dc: ["a"] }),
      e("cn=g,ou=new,dc=a", { objectClass: ["groupOfNames"], cn: ["g"], member: ["cn=u,ou=p,dc=a"] }),
      e("ou=new,dc=a", { objectClass: ["organizationalUnit"], ou: ["new"] }),
      e("cn=u,ou=p,dc=a", { cn: ["u"], description: ["new"], entryUUID: ["1"] }, ["jpegPhoto"]),
    ];
    const target = [
      e("dc=b", { objectClass: ["DOMAIN"], dc: ["b"] }),
      e("CN=U,ou=p,dc=b", { cn: ["u"], description: ["old"], title: ["x"], entryUUID: ["2"], jpegPhoto: ["?"] }),
      e("ou=gone,dc=b", { ou: ["gone"] }),
      e("cn=c,ou=gone,dc=b", { cn: ["c"] }),
    ];
    const plan = buildSyncPlan(source, target, opts({ deleteExtraEntries: true }));
    expect(plan.items.map((i) => `${i.kind}:${i.dn}`)).toEqual([
      "add:ou=new,dc=b",
      "add:cn=g,ou=new,dc=b",
      "modify:CN=U,ou=p,dc=b",
      "delete:cn=c,ou=gone,dc=b",
      "delete:ou=gone,dc=b",
    ]);
    const group = plan.items[1];
    expect(group.kind === "add" && group.entry.attributes.find((a) => a.attr === "member")?.values).toEqual(["cn=u,ou=p,dc=b"]);
    const mod = plan.items[2];
    expect(mod.kind === "modify" && mod.mods).toEqual([
      { op: "REPLACE", attr: "description", values: ["new"] },
      { op: "DELETE", attr: "title", values: [] },
    ]);
    expect(mod.kind === "modify" && mod.skipped).toEqual(["jpegPhoto"]);
    // dc differs but is the RDN attribute — never modified
    expect(plan.unchanged).toBe(1);
  });

  it("honours removeExtraAttrs=false and ignore list", () => {
    const plan = buildSyncPlan(
      [e("cn=u,dc=a", { cn: ["u"], description: ["d"] })],
      [e("cn=u,dc=b", { cn: ["u"], title: ["t"] })],
      opts({ removeExtraAttrs: false, ignoreAttrs: ["Description"] }),
    );
    expect(plan.items).toEqual([]);
    expect(plan.unchanged).toBe(1);
  });
});
