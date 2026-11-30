import type { UndoRecord } from "../../types";
import * as api from "../../api/commands";
import { UNDO_MAX_RECORDS, loadUndoRecords, saveUndoRecords } from "../persistence";
import { broadcast } from "../sync";
import type { SliceCreator } from "./types";

export interface UndoSlice {
  undoHistory: UndoRecord[];
  loadUndoHistory: () => Promise<void>;
  pushUndo: (record: UndoRecord) => Promise<void>;
  performUndo: (id: string) => Promise<void>;
  removeUndoRecord: (id: string) => Promise<void>;
  clearUndoHistory: () => Promise<void>;
}

export const createUndoSlice: SliceCreator<UndoSlice> = (set, get) => ({
  undoHistory: [],


  loadUndoHistory: async () => {
    const profileId = get().activeProfile?.id;
    if (!profileId) return;
    const records = await loadUndoRecords(profileId);
    set({ undoHistory: records });
  },

  pushUndo: async (record) => {
    const profileId = get().activeProfile?.id;
    if (!profileId) return;
    const updated = [record, ...await loadUndoRecords(profileId)].slice(0, UNDO_MAX_RECORDS);
    set({ undoHistory: updated });
    await saveUndoRecords(profileId, updated);
    broadcast("undo", profileId);
  },

  performUndo: async (id) => {
    const record = get().undoHistory.find(r => r.id === id);
    if (!record) return;

    if (record.operationType === "modify" && record.inverseMods) {
      await api.modifyEntry(record.dn, record.inverseMods);
      if (get().selectedDn === record.dn) {
        const entry = await api.getEntry(record.dn);
        set({ selectedEntry: entry });
      }
    } else if (record.operationType === "delete" && record.snapshot) {
      const { dn, attributes } = record.snapshot;
      await api.addEntry({
        dn,
        attributes: attributes.map(a => ({ op: "ADD" as const, attr: a.name, values: a.values })),
      });
    } else if (record.operationType === "add") {
      await api.deleteEntry(record.dn);
      if (get().selectedDn === record.dn) {
        set({ selectedDn: null, selectedEntry: null });
      }
    } else if (record.operationType === "rename" && record.inverseRename) {
      const { newRdn, deleteOldRdn, newSuperior } = record.inverseRename;
      await api.renameEntry(record.dn, newRdn, deleteOldRdn, newSuperior);
      const restoredDn = newSuperior
        ? `${newRdn},${newSuperior}`
        : `${newRdn},${record.dn.includes(",") ? record.dn.slice(record.dn.indexOf(",") + 1) : ""}`;
      set({ selectedDn: restoredDn });
      const entry = await api.getEntry(restoredDn).catch(() => null);
      if (entry) set({ selectedEntry: entry });
    } else if (record.operationType === "schema" && record.inverseSchema) {
      const { schemaDn, attrName, oldRaw, newRaw } = record.inverseSchema;
      await api.modifySchemaEntry(schemaDn, attrName, oldRaw, newRaw);
      // Reload schema to reflect changes
      const schema = await api.getSchema().catch(() => null);
      if (schema) set({ schema });
    }

    // Remove the record after successful undo
    await get().removeUndoRecord(id);
  },

  removeUndoRecord: async (id) => {
    const profileId = get().activeProfile?.id;
    if (!profileId) return;
    const updated = (await loadUndoRecords(profileId)).filter(r => r.id !== id);
    set({ undoHistory: updated });
    await saveUndoRecords(profileId, updated);
    broadcast("undo", profileId);
  },

  clearUndoHistory: async () => {
    const profileId = get().activeProfile?.id;
    if (!profileId) return;
    set({ undoHistory: [] });
    await saveUndoRecords(profileId, []);
    broadcast("undo", profileId);
  },
});
