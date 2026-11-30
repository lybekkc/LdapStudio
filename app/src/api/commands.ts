import { invoke } from "@tauri-apps/api/core";
import type {
  BatchOp, BatchOpResult, ChildrenPage, ConnectionProfile, LdapEntry, LdapMod,
  LdifImportResult, NewEntry, SchemaInfo, SearchPage, SearchRunOptions, ServerInfo, SiblingAnalysis, SubtreeRead,
} from "../types";

export const connect    = (profile: ConnectionProfile) => invoke<ServerInfo>("connect", { profile });
export const disconnect = () => invoke<void>("disconnect");
export const openNewWindow = () => invoke<string>("open_new_window");
export const platformCapabilities = () => invoke<{ gssapi: boolean }>("platform_capabilities");
export const ping       = () => invoke<boolean>("ping");
export const setActiveBaseDn = (dn: string) => invoke<void>("set_active_base_dn", { dn });

export const listChildren     = (dn: string) => invoke<ChildrenPage>("list_children", { dn });
export const listChildrenMore = (dn: string) => invoke<ChildrenPage>("list_children_more", { dn });
export const getEntry         = (dn: string) => invoke<LdapEntry>("get_entry", { dn });
export const setPageSize      = (size: number) => invoke<void>("set_page_size", { size });

export const getSchema = () => invoke<SchemaInfo>("get_schema");

export const searchPage = (
  base: string, filter: string, scope: string,
  pageSize?: number, opts?: SearchRunOptions,
) => {
  const attrs = parseAttrs(opts?.returningAttributes);
  return invoke<SearchPage>("search_page", {
    base, filter, scope, pageSize,
    attrs: attrs.length ? attrs : undefined,
    sizeLimit: opts?.countLimit ?? undefined,
    timeLimit: opts?.timeLimit ?? undefined,
    deref: opts?.deref ?? undefined,
    // DN is not an attribute; servers cannot sort on it.
    sortBy: opts?.sortBy && opts.sortBy.toLowerCase() !== "dn" ? opts.sortBy : undefined,
    sortDesc: opts?.sortDesc ?? undefined,
  });
};

export const searchNextPage = (
  base: string, filter: string, scope: string,
  pageSize?: number, opts?: SearchRunOptions,
) => {
  const attrs = parseAttrs(opts?.returningAttributes);
  return invoke<SearchPage>("search_next_page", {
    base, filter, scope, pageSize,
    attrs: attrs.length ? attrs : undefined,
    sizeLimit: opts?.countLimit ?? undefined,
    timeLimit: opts?.timeLimit ?? undefined,
    deref: opts?.deref ?? undefined,
    // DN is not an attribute; servers cannot sort on it.
    sortBy: opts?.sortBy && opts.sortBy.toLowerCase() !== "dn" ? opts.sortBy : undefined,
    sortDesc: opts?.sortDesc ?? undefined,
  });
};

/** Parse a comma/space-separated attribute list string into an array. */
function parseAttrs(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return raw.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
}

/** RFC 3062 Password Modify; omit newPassword to let the server generate one (returned). */
export const passwordModify = (userDn: string | null, oldPassword: string | null, newPassword: string | null) =>
  invoke<string | null>("password_modify", { userDn, oldPassword, newPassword });

export const cancelSearch   = () => invoke<void>("cancel_search");
/** Small unpaged search (does not disturb the Search tab's paging state). */
export const quickSearch    = (base: string, filter: string, limit = 20, attrs?: string[]) =>
  invoke<LdapEntry[]>("quick_search", { base, filter, limit, attrs: attrs ?? null });

export const saveProfile   = (profile: ConnectionProfile) => invoke<void>("save_profile", { profile });
export const listProfiles  = () => invoke<ConnectionProfile[]>("list_profiles");
export const deleteProfile = (id: string) => invoke<void>("delete_profile", { id });

/** Passwords live in the OS keychain; the backend fills them in on connect when the profile's password is empty. */
export const storeProfilePassword  = (profileId: string, password: string) =>
  invoke<void>("store_profile_password", { profileId, password });
export const deleteProfilePassword = (profileId: string) =>
  invoke<void>("delete_profile_password", { profileId });

// ─── Write operations ────────────────────────────────────────────────────────

export const modifyEntry = (dn: string, mods: LdapMod[]) =>
  invoke<void>("modify_entry", { dn, mods });

export const deleteEntry = (dn: string) =>
  invoke<void>("delete_entry", { dn });

export const addEntry = (entry: NewEntry) =>
  invoke<void>("add_entry", { entry });

export const renameEntry = (
  dn: string,
  newRdn: string,
  deleteOldRdn: boolean,
  newSuperior?: string,
) => invoke<void>("rename_entry", { dn, newRdn, deleteOldRdn, newSuperior: newSuperior ?? null });

export const analyzeSiblings = (parentDn: string, sampleSize = 25) =>
  invoke<SiblingAnalysis>("analyze_siblings", { parentDn, sampleSize });

export const modifySchemaEntry = (
  schemaDn: string,
  attrName: string,
  oldRaw: string,
  newRaw: string,
) => invoke<void>("modify_schema_entry", { schemaDn, attrName, oldRaw, newRaw });

export const exportLdif = (
  baseDn: string,
  filter: string,
  scope: string,
  includeOperational: boolean,
  maxEntries: number,
) => invoke<string>("export_ldif", { baseDn, filter, scope, includeOperational, maxEntries });

export const exportEntries = (
  baseDn: string,
  filter: string,
  scope: string,
  includeOperational: boolean,
  maxEntries: number,
) => invoke<import("../types").LdapEntry[]>(
  "export_entries", { baseDn, filter, scope, includeOperational, maxEntries }
);

export const importLdif = (
  content: string,
  dryRun: boolean,
  continueOnError: boolean,
) => invoke<LdifImportResult>("import_ldif", { content, dryRun, continueOnError });


export const fetchRemoteSchema = (profile: ConnectionProfile) =>
  invoke<SchemaInfo>("fetch_remote_schema", { profile });
export const readSubtree = (base: string, limit?: number) =>
  invoke<LdapEntry[]>("read_subtree", { base, limit });
/** Read a subtree's user attributes; `profile` null = active connection. */
export const readSubtreeEntries = (profile: ConnectionProfile | null, base: string, limit?: number) =>
  invoke<SubtreeRead>("read_subtree_entries", { profile, base, limit });
/** Apply writes in order (continues past failures); `profile` null = active connection. */
export const applyBatch = (profile: ConnectionProfile | null, ops: BatchOp[]) =>
  invoke<BatchOpResult[]>("apply_batch", { profile, ops });
export const fetchRemoteEntry = (profile: ConnectionProfile, dn: string) =>
  invoke<LdapEntry | null>("fetch_remote_entry", { profile, dn });

export const applySchemaChangeRemote = (
  profile: ConnectionProfile,
  schemaDn: string,
  attrName: string,
  oldRaw: string,
  newRaw: string,
) => invoke<void>("apply_schema_change_remote", { profile, schemaDn, attrName, oldRaw, newRaw });

// ─── Updater ──────────────────────────────────────────────────────────────────

export interface UpdaterStatus { enabled: boolean; currentVersion: string }
export interface UpdateInfo { version: string; currentVersion: string; notes: string | null; date: string | null }

export const updaterStatus = () => invoke<UpdaterStatus>("updater_status");
export const checkUpdate   = () => invoke<UpdateInfo | null>("check_update");
/** Downloads, installs and restarts; emits `update-progress` {downloaded, total}. */
export const installUpdate = () => invoke<void>("install_update");
