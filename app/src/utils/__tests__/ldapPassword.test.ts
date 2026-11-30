import { describe, expect, it } from "vitest";
import {
  extractScheme, hashLdapPassword, isAlreadyHashed, isPasswordAttr, processPasswordMods,
} from "../ldapPassword";

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

describe("ldapPassword", () => {
  it("detects password attributes", () => {
    expect(isPasswordAttr("userPassword")).toBe(true);
    expect(isPasswordAttr("unicodePwd")).toBe(true);
    expect(isPasswordAttr("adminPassword")).toBe(true);
    expect(isPasswordAttr("mail")).toBe(false);
  });

  it("recognises hashed values and schemes", () => {
    expect(isAlreadyHashed("{SSHA512}abc")).toBe(true);
    expect(isAlreadyHashed("{crypt}abc")).toBe(false);
    expect(isAlreadyHashed("secret")).toBe(false);
    expect(extractScheme("{PBKDF2-SHA256}x")).toBe("PBKDF2-SHA256");
    expect(extractScheme("plain")).toBeNull();
  });

  it.each([["SSHA", 20], ["SSHA256", 32], ["SSHA512", 64]] as const)(
    "produces a verifiable %s hash", async (scheme, digestLen) => {
      const hashed = await hashLdapPassword("hemmelig", scheme);
      expect(extractScheme(hashed)).toBe(scheme);
      const bytes = b64ToBytes(hashed.slice(scheme.length + 2));
      expect(bytes.length).toBe(digestLen + 16);
      const salt = bytes.slice(digestLen);
      const pw = new TextEncoder().encode("hemmelig");
      const algo = { SSHA: "SHA-1", SSHA256: "SHA-256", SSHA512: "SHA-512" }[scheme];
      const expected = new Uint8Array(
        await crypto.subtle.digest(algo, new Uint8Array([...pw, ...salt])),
      );
      expect(Array.from(bytes.slice(0, digestLen))).toEqual(Array.from(expected));
    },
  );

  it("only hashes plain-text password values", async () => {
    const out = await processPasswordMods([
      { op: "REPLACE", attr: "userPassword", values: ["plain", "{SSHA}already"] },
      { op: "REPLACE", attr: "mail", values: ["plain"] },
    ], "SSHA256");
    expect(out[0].values[0]).toMatch(/^\{SSHA256\}/);
    expect(out[0].values[1]).toBe("{SSHA}already");
    expect(out[1].values).toEqual(["plain"]);
  });
});

describe("generatePassword", () => {
  it("has the requested length and every character class", async () => {
    const { generatePassword, passwordEntropy } = await import("../ldapPassword");
    for (let i = 0; i < 50; i++) {
      const p = generatePassword(16);
      expect(p).toHaveLength(16);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[^A-Za-z0-9]/);
      expect(p).not.toMatch(/[0O1lI]/);
    }
    expect(new Set(Array.from({ length: 20 }, () => generatePassword())).size).toBe(20);
    expect(passwordEntropy("")).toBe(0);
    expect(passwordEntropy("abcdefgh")).toBe(38);
    expect(passwordEntropy(generatePassword(20))).toBeGreaterThan(120);
  });
});
