import { useCallback } from "react";
import { useAppStore } from "../store/appStore";
import { resolveLang, translate, type Lang, type TFunction } from "./index";

/** Current UI language, resolved from the persisted setting. */
export function useLang(): Lang {
  return resolveLang(useAppStore((s) => s.language));
}

/** Translation function bound to the current UI language; re-renders on language change. */
export function useT(): TFunction {
  const lang = useLang();
  return useCallback<TFunction>((key, vars) => translate(lang, key, vars), [lang]);
}
