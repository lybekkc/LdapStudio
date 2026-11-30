import type { SchemaInfo, UndoRecord } from "../../types";
import * as api from "../../api/commands";
import type { SliceCreator } from "./types";

export interface SchemaSlice {
  schema: SchemaInfo | null;
  schemaLoading: boolean;
  loadSchema: () => Promise<void>;
  reloadSchema: () => Promise<void>;
  modifySchemaEntry: (
    schemaDn: string,
    attrName: string,
    oldRaw: string,
    newRaw: string,
    description?: string,
  ) => Promise<void>;
}

export const createSchemaSlice: SliceCreator<SchemaSlice> = (set, get) => ({
  schema: null,
  schemaLoading: false,


  loadSchema: async () => {
    if (get().schema) return;
    set({ schemaLoading: true });
    try {
      const schema = await api.getSchema();
      set({ schema });
    } finally {
      set({ schemaLoading: false });
    }
  },

  reloadSchema: async () => {
    set({ schema: null, schemaLoading: true });
    try {
      const schema = await api.getSchema();
      set({ schema });
    } finally {
      set({ schemaLoading: false });
    }
  },

  modifySchemaEntry: async (schemaDn, attrName, oldRaw, newRaw, description) => {
    await api.modifySchemaEntry(schemaDn, attrName, oldRaw, newRaw);

    const profileId = get().activeProfile?.id;
    if (profileId) {
      // Determine operation type for description
      const opLabel = !oldRaw ? "Created" : !newRaw ? "Deleted" : "Modified";
      const typeLabel = attrName === "objectClasses" ? "ObjectClass" : "AttributeType";
      const record: UndoRecord = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        dn: schemaDn,
        description: description ?? `${opLabel} ${typeLabel}`,
        operationType: "schema",
        inverseSchema: {
          schemaDn,
          attrName,
          oldRaw:  newRaw,   // inverse: delete the new one
          newRaw:  oldRaw,   // inverse: restore the old one
        },
      };
      await get().pushUndo(record);
    }
  },
});
