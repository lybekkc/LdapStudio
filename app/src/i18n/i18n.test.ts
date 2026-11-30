import { describe, expect, it } from "vitest";
import { resolveLang, translate } from "./index";
import { en, type MessageKey } from "./en";
import { nb } from "./nb";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n", () => {
  it("resolves explicit and system languages", () => {
    expect(resolveLang("en", "nb-NO")).toBe("en");
    expect(resolveLang("nb", "en-US")).toBe("nb");
    expect(resolveLang("auto", "nb-NO")).toBe("nb");
    expect(resolveLang("auto", "nn")).toBe("nb");
    expect(resolveLang("auto", "no")).toBe("nb");
    expect(resolveLang("auto", "de-DE")).toBe("en");
    expect(resolveLang(undefined, "")).toBe("en");
  });

  it("interpolates variables and leaves unknown placeholders intact", () => {
    expect(translate("en", "palette.connectTo", { name: "Prod" })).toBe("Connect to Prod");
    expect(translate("nb", "palette.connectTo", { name: "Prod" })).toBe("Koble til Prod");
    expect(translate("en", "palette.connectTo")).toBe("Connect to {name}");
  });

  it("falls back to English for missing translations", () => {
    const key = "common.cancel" as MessageKey;
    const saved = nb[key];
    delete nb[key];
    try {
      expect(translate("nb", key)).toBe(en[key]);
    } finally {
      nb[key] = saved;
    }
  });

  it("Norwegian strings use the same placeholders as English", () => {
    for (const [key, value] of Object.entries(nb) as [MessageKey, string][]) {
      expect(placeholders(value), key).toEqual(placeholders(en[key]));
    }
  });

  it("Norwegian dictionary is complete", () => {
    const missing = (Object.keys(en) as MessageKey[]).filter((k) => !(k in nb));
    expect(missing).toEqual([]);
  });
});
