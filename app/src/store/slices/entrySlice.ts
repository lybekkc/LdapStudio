import { inverseMod } from "../../utils/undoInverse";
import type { ChildrenPage, ClipboardEntry, LdapEntry, LdapMod, NewEntry, UndoRecord } from "../../types";
import * as api from "../../api/commands";
import { isConnectionError } from "../connection";
import { SENSITIVE_ATTRS, SKIP_ON_COPY } from "../persistence";
import { broadcast } from "../sync";
import type { SliceCreator } from "./types";

export interface EntrySlice {
  selectedDn: string | null;
  selectedEntry: LdapEntry | null;
  entryLoading: boolean;
  lastDeletedDn: string | null;
  /** Incremented every time the tree should fully reload from the server */
  ditTreeVersion: number;
  refreshDitTree: () => void;

  loadChildren: (dn: string) => Promise<ChildrenPage>;
  loadMoreChildren: (dn: string) => Promise<ChildrenPage>;
  selectEntry: (dn: string) => Promise<void>;
  modifyEntry: (dn: string, mods: LdapMod[]) => Promise<void>;
  /**
   * Apply pre-planned modifications to many entries, one request per entry. Each successful
   * entry gets its own undo record. Continues after failures; returns per-DN errors.
   */
  bulkModify: (
    plans: { dn: string; mods: LdapMod[]; inverse: LdapMod[] }[],
    onProgress?: (done: number, total: number) => void,
    shouldStop?: () => boolean,
  ) => Promise<{ ok: string[]; failed: { dn: string; error: string }[] }>;
  deleteEntry: (dn: string) => Promise<void>;
  addEntry: (entry: NewEntry) => Promise<void>;
  renameEntry: (dn: string, newRdn: string, deleteOldRdn: boolean, newSuperior?: string) => Promise<string>;

  clipboardEntry: ClipboardEntry | null;
  copyEntryToClipboard: (entry: LdapEntry) => void;
  clearEntryClipboard: () => void;
}

export const createEntrySlice: SliceCreator<EntrySlice> = (set, get) => ({
  selectedDn: null,
  selectedEntry: null,
  entryLoading: false,
  lastDeletedDn: null,
  ditTreeVersion: 0,
  clipboardEntry: null,


  refreshDitTree: () => set(s => ({ ditTreeVersion: s.ditTreeVersion + 1 })),

  loadChildren: async (dn) => {
    try { return await api.listChildren(dn); }
    catch (e) { if (isConnectionError(e)) get().triggerReconnect(); throw e; }
  },
  loadMoreChildren: async (dn) => {
    try { return await api.listChildrenMore(dn); }
    catch (e) { if (isConnectionError(e)) get().triggerReconnect(); throw e; }
  },

  selectEntry: async (dn) => {
    set({ selectedDn: dn, entryLoading: true, selectedEntry: null });
    try {
      const entry = await api.getEntry(dn);
      set({ selectedEntry: entry });
    } catch (e) {
      if (isConnectionError(e)) get().triggerReconnect();
    } finally {
      set({ entryLoading: false });
    }
  },

  modifyEntry: async (dn, mods) => {
    const profileId = get().activeProfile?.id;
    const selected = get().selectedEntry;
    const isSelected = !!selected && selected.dn.toLowerCase() === dn.toLowerCase();
    // Snapshot the entry actually being modified (it may not be the selected one)
    const currentEntry = isSelected ? selected : await api.getEntry(dn).catch(() => null);

    // Capture inverse mods (restore old values) before writing
    if (profileId && currentEntry) {
      const inverseMods: LdapMod[] = [];
      let hasRedacted = false;
      for (const mod of mods) {
        if (SENSITIVE_ATTRS.has(mod.attr.toLowerCase())) { hasRedacted = true; continue; }
        const existing = currentEntry.attributes.find(
          a => a.name.toLowerCase() === mod.attr.toLowerCase()
        );
        inverseMods.push(inverseMod(mod, existing?.values ?? []));
      }
      if (inverseMods.length > 0) {
        const record: UndoRecord = {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          dn,
          description: `Modified ${inverseMods.map(m => m.attr).join(", ")}`,
          operationType: "modify",
          inverseMods,
          hasRedactedAttrs: hasRedacted,
        };
        await get().pushUndo(record);
      }
    }

    try {
      await api.modifyEntry(dn, mods);
      if (isSelected) {
        const entry = await api.getEntry(dn);
        set({ selectedEntry: entry });
      }
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "modify", dn,
        details: mods.map(m => `${m.op.toLowerCase()}: ${m.attr}`).join("\n"),
        success: true,
      });
    } catch (e) {
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "modify", dn,
        details: mods.map(m => `${m.op.toLowerCase()}: ${m.attr}`).join("\n"),
        success: false, error: String(e),
      });
      throw e;
    }
  },

  bulkModify: async (plans, onProgress, shouldStop) => {
    const ok: string[] = [];
    const failed: { dn: string; error: string }[] = [];
    let done = 0;
    for (const plan of plans) {
      if (shouldStop?.()) break;
      const details = plan.mods.map(m => `${m.op.toLowerCase()}: ${m.attr}`).join("\n");
      try {
        await api.modifyEntry(plan.dn, plan.mods);
        ok.push(plan.dn);
        get().addModLog({
          id: crypto.randomUUID(), timestamp: new Date().toISOString(),
          operation: "modify", dn: plan.dn, details: `[bulk]\n${details}`, success: true,
        });
        const inverseMods = plan.inverse.filter(m => !SENSITIVE_ATTRS.has(m.attr.toLowerCase()));
        if (inverseMods.length > 0) {
          await get().pushUndo({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            dn: plan.dn,
            description: `Bulk modified ${inverseMods.map(m => m.attr).join(", ")}`,
            operationType: "modify",
            inverseMods,
            hasRedactedAttrs: inverseMods.length < plan.inverse.length,
          });
        }
      } catch (e) {
        failed.push({ dn: plan.dn, error: String(e) });
        get().addModLog({
          id: crypto.randomUUID(), timestamp: new Date().toISOString(),
          operation: "modify", dn: plan.dn, details: `[bulk]\n${details}`, success: false, error: String(e),
        });
        if (isConnectionError(e)) { get().triggerReconnect(); break; }
      }
      onProgress?.(++done, plans.length);
    }
    const sel = get().selectedDn;
    if (sel && ok.includes(sel)) {
      try { set({ selectedEntry: await api.getEntry(sel) }); } catch { /* ignore */ }
    }
    return { ok, failed };
  },

  deleteEntry: async (dn) => {
    const profileId = get().activeProfile?.id;
    const currentEntry = get().selectedEntry ?? await api.getEntry(dn).catch(() => null);

    if (profileId && currentEntry) {
      let hasRedacted = false;
      const attrs = currentEntry.attributes
        .filter(a => !a.isOperational)
        .filter(a => {
          if (SENSITIVE_ATTRS.has(a.name.toLowerCase())) { hasRedacted = true; return false; }
          return true;
        })
        .map(a => ({ name: a.name, values: a.values }));

      const record: UndoRecord = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        dn,
        description: `Deleted entry`,
        operationType: "delete",
        snapshot: { dn, attributes: attrs },
        hasRedactedAttrs: hasRedacted,
      };
      await get().pushUndo(record);
    }

    try {
      await api.deleteEntry(dn);
      set({ selectedDn: null, selectedEntry: null, lastDeletedDn: dn });
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "delete", dn, details: "changetype: delete", success: true,
      });
    } catch (e) {
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "delete", dn, details: "changetype: delete", success: false, error: String(e),
      });
      throw e;
    }
  },

  addEntry: async (entry) => {
    try {
      await api.addEntry(entry);
      const profileId = get().activeProfile?.id;
      if (profileId) {
        const record: UndoRecord = {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          dn: entry.dn,
          description: `Created entry`,
          operationType: "add",
        };
        await get().pushUndo(record);
      }
      const loaded = await api.getEntry(entry.dn);
      set({ selectedDn: entry.dn, selectedEntry: loaded });
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "add", dn: entry.dn,
        details: `changetype: add\nobjectClass: ${entry.attributes.find(a => a.attr === "objectClass")?.values.join(", ") ?? ""}`,
        success: true,
      });
    } catch (e) {
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "add", dn: entry.dn,
        details: "changetype: add", success: false, error: String(e),
      });
      throw e;
    }
  },

  renameEntry: async (dn, newRdn, deleteOldRdn, newSuperior) => {
    // Compute new DN for undo record
    const oldRdn = dn.split(",")[0] ?? dn;
    const oldParent = dn.includes(",") ? dn.slice(dn.indexOf(",") + 1) : undefined;
    const newParent = newSuperior ?? oldParent ?? "";
    const newDn = newParent ? `${newRdn},${newParent}` : newRdn;

    try {
      await api.renameEntry(dn, newRdn, deleteOldRdn, newSuperior);
    } catch (e) {
      get().addModLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        operation: "rename", dn,
        details: `changetype: moddn\nnewrdn: ${newRdn}${newSuperior ? `\nnewsuperior: ${newSuperior}` : ""}`,
        success: false, error: String(e),
      });
      throw e;
    }

    const profileId = get().activeProfile?.id;
    if (profileId) {
      const parts = [];
      if (oldRdn !== newRdn) parts.push(`RDN: ${oldRdn} → ${newRdn}`);
      if (newSuperior) parts.push(`moved to ${newSuperior}`);
      const record: UndoRecord = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        dn: newDn,
        description: parts.join(", ") || "Renamed",
        operationType: "rename",
        inverseRename: {
          newRdn: oldRdn,
          deleteOldRdn: true,
          newSuperior: newSuperior ? oldParent : undefined,
        },
      };
      await get().pushUndo(record);
    }

    get().addModLog({
      id: crypto.randomUUID(), timestamp: new Date().toISOString(),
      operation: "rename", dn,
      details: `changetype: moddn\nnewrdn: ${newRdn}${newSuperior ? `\nnewsuperior: ${newSuperior}` : ""}`,
      success: true,
    });

    // Update selected DN to new location
    set({ selectedDn: newDn });
    const reloaded = await api.getEntry(newDn).catch(() => null);
    if (reloaded) set({ selectedEntry: reloaded });

    return newDn;
  },

  copyEntryToClipboard: (entry) => {
    const rdnAttr = entry.dn.split(",")[0]?.split("=")[0] ?? "cn";
    const objectClasses = entry.attributes
      .find(a => a.name.toLowerCase() === "objectclass")?.values ?? [];
    const attrs = entry.attributes
      .filter(a =>
        a.name.toLowerCase() !== "objectclass" &&
        !a.isOperational &&
        !SKIP_ON_COPY.has(a.name.toLowerCase())
      )
      .map(a => ({ name: a.name, value: a.values[0] ?? "" }));
    const clipboardEntry: ClipboardEntry = {
      sourceDn: entry.dn,
      rdnAttr,
      objectClasses,
      attrs,
      timestamp: new Date().toISOString(),
    };
    set({ clipboardEntry });
    // Share with other windows so entries can be copied between servers
    broadcast("clipboard", undefined, clipboardEntry);
  },

  clearEntryClipboard: () => set({ clipboardEntry: null }),
});
