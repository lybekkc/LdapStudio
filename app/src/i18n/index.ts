import { en, type MessageKey } from "./en";
import { nb } from "./nb";

export type { MessageKey };
export type Lang = "en" | "nb";
export type LangSetting = "auto" | Lang;

export const LANGUAGES: { value: LangSetting; label: string }[] = [
  { value: "auto", label: "Auto (system)" },
  { value: "en",   label: "English" },
  { value: "nb",   label: "Norsk (bokmål)" },
];

const DICTS: Record<Lang, Partial<Record<MessageKey, string>>> = { en, nb };

/** Map a setting (and the OS/browser locale for "auto") to a supported language. */
export function resolveLang(setting: LangSetting | undefined, systemLocale?: string): Lang {
  if (setting === "en" || setting === "nb") return setting;
  const loc = (systemLocale ?? (typeof navigator !== "undefined" ? navigator.language : "") ?? "").toLowerCase();
  return /^(nb|nn|no)\b/.test(loc) ? "nb" : "en";
}

/** Translate `key` into `lang`, falling back to English; `{name}` placeholders are filled from `vars`. */
export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  const msg = DICTS[lang][key] ?? en[key] ?? key;
  if (!vars) return msg;
  return msg.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export type TFunction = (key: MessageKey, vars?: Record<string, string | number>) => string;
