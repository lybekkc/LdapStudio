import { Store } from "@tauri-apps/plugin-store";
import type { LangSetting } from "../i18n";
import type { ConnectionProfile, SavedSearch, UndoRecord } from "../types";
import * as api from "../api/commands";
import type { EntryTemplate } from "../utils/entryTemplates";

let _store: Store | null = null;
const STORE_FILE   = "profiles.json";
const PROFILES_KEY = "profiles";
const SETTINGS_KEY = "settings";
export const DEFAULT_DATE_FORMAT = "DD.MM.YYYY HH:mm:ss";

// ─── Per-profile undo history helpers ────────────────────────────────────────

export const UNDO_MAX_RECORDS = 100;

/** Password-like attributes we never store in snapshots */
export const SENSITIVE_ATTRS = new Set([
  "userpassword", "unicodepwd", "sambantpassword", "sambalmpassword",
  "authpassword", "cleartextpassword", "password",
]);

/** Attributes never copied to clipboard */
export const SKIP_ON_COPY = new Set([
  // Server-generated unique / operational
  "entryuuid", "entrydn", "createtimestamp", "modifytimestamp",
  "creatorsname", "modifiersname", "structuralobjectclass",
  "subschemasubentry", "hassubordinates", "numsubordinates",
  "pwdchangedtime", "pwdaccountlockedtime", "pwdfailuretime",
  "ds-pwp-password-policy-dn",
  // Passwords
  ...Array.from(SENSITIVE_ATTRS),
]);


export async function loadUndoRecords(profileId: string): Promise<UndoRecord[]> {
  const store = await Store.load(`undo-${profileId}.json`);
  return (await store.get<UndoRecord[]>("history")) ?? [];
}

export async function saveUndoRecords(profileId: string, records: UndoRecord[]): Promise<void> {
  const store = await Store.load(`undo-${profileId}.json`);
  await store.set("history", records.slice(0, UNDO_MAX_RECORDS));
  await store.save();
}

export interface PersistedSettings {
  pageSize: number;
  showOcBrowser: boolean;
  showOcSearch: boolean;
  browserSplitSize: number;
  searchSplitSize: number;
  lastExportDir: string;
  lastImportDir: string;
  dateFormat: string;
  autoUpdateCheck: boolean;
  language: LangSetting;
}

export async function getStore(): Promise<Store> {
  if (!_store) {
    _store = await Store.load(STORE_FILE);
  }
  return _store;
}

export async function persistProfiles(profiles: ConnectionProfile[]) {
  const store = await getStore();
  await store.set(PROFILES_KEY, profiles);
  await store.save();
}

/** Pre-0.10 "SASL PLAIN" was really a simple bind with authz_id as bind DN. */
export function migrateLegacyAuth(p: ConnectionProfile): ConnectionProfile {
  const auth = p.auth as unknown as { kind: string; authz_id?: string; password?: string };
  if (auth.kind !== "SASL_PLAIN") return p;
  return { ...p, auth: { kind: "SIMPLE_BIND", bind_dn: auth.authz_id ?? "", password: auth.password ?? "" } };
}

/**
 * Moves the profile's password into the OS keychain and returns the profile with
 * an empty password (safe to persist). If the keychain is unavailable (e.g. no
 * Secret Service on Linux), the password is kept inline as a fallback.
 */
export async function secureProfile(p: ConnectionProfile): Promise<ConnectionProfile> {
  if (p.auth.kind !== "SIMPLE_BIND" || !p.auth.password) return p;
  try {
    await api.storeProfilePassword(p.id, p.auth.password);
    return { ...p, auth: { ...p.auth, password: "" } };
  } catch (e) {
    console.warn("OS keychain unavailable – keeping password in profiles.json:", e);
    return p;
  }
}

export async function loadPersistedProfiles(): Promise<ConnectionProfile[]> {
  const store = await getStore();
  const raw = (await store.get<ConnectionProfile[]>(PROFILES_KEY)) ?? [];
  // Migrate legacy auth kinds and plaintext passwords from older versions
  const secured = await Promise.all(raw.map((p) => secureProfile(migrateLegacyAuth(p))));
  if (secured.some((p, i) => p !== raw[i])) await persistProfiles(secured);
  return secured;
}

// ─── Per-profile saved searches ──────────────────────────────────────────────

export async function loadProfileSearches(profileId: string): Promise<SavedSearch[]> {
  const store = await Store.load(`searches-${profileId}.json`);
  return (await store.get<SavedSearch[]>("searches")) ?? [];
}

export async function saveProfileSearches(profileId: string, searches: SavedSearch[]): Promise<void> {
  const store = await Store.load(`searches-${profileId}.json`);
  await store.set("searches", searches);
  await store.save();
}

export async function persistSettings(s: PersistedSettings) {
  const store = await getStore();
  await store.set(SETTINGS_KEY, s);
  await store.save();
}

export async function loadPersistedSettings(): Promise<PersistedSettings> {
  const store = await getStore();
  const s = ((await store.get<PersistedSettings>(SETTINGS_KEY)) ?? {}) as Partial<PersistedSettings>;
  return {
    pageSize:         s.pageSize         ?? 100,
    showOcBrowser:    s.showOcBrowser    ?? true,
    showOcSearch:     s.showOcSearch     ?? true,
    browserSplitSize: s.browserSplitSize ?? 300,
    searchSplitSize:  s.searchSplitSize  ?? 360,
    lastExportDir:    s.lastExportDir    ?? "",
    lastImportDir:    s.lastImportDir    ?? "",
    dateFormat:       s.dateFormat       ?? DEFAULT_DATE_FORMAT,
    autoUpdateCheck:  s.autoUpdateCheck  ?? true,
    language:         s.language         ?? "auto",
  };
}

/** Pick the persisted settings out of the full store state */
export function settingsOf(s: PersistedSettings): PersistedSettings {
  return {
    pageSize: s.pageSize, showOcBrowser: s.showOcBrowser, showOcSearch: s.showOcSearch,
    browserSplitSize: s.browserSplitSize, searchSplitSize: s.searchSplitSize,
    lastExportDir: s.lastExportDir, lastImportDir: s.lastImportDir, dateFormat: s.dateFormat,
    autoUpdateCheck: s.autoUpdateCheck, language: s.language,
  };
}

// ─── User-defined entry templates (shared across profiles) ───────────────────

const TEMPLATES_KEY = "entryTemplates";

export async function loadEntryTemplates(): Promise<EntryTemplate[]> {
  const store = await getStore();
  return (await store.get<EntryTemplate[]>(TEMPLATES_KEY)) ?? [];
}

export async function saveEntryTemplates(templates: EntryTemplate[]): Promise<void> {
  const store = await getStore();
  // derive functions aren't serialisable; user templates never have them
  await store.set(TEMPLATES_KEY, templates.map(({ derive: _d, ...t }) => t));
  await store.save();
}
