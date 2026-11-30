import { create } from "zustand";
import type { AppStore } from "./slices/types";
import { createConnectionSlice } from "./slices/connectionSlice";
import { createEntrySlice } from "./slices/entrySlice";
import { createSchemaSlice } from "./slices/schemaSlice";
import { createSearchSlice } from "./slices/searchSlice";
import { createUiSlice } from "./slices/uiSlice";
import { createUndoSlice } from "./slices/undoSlice";

export { MAX_RECONNECT_ATTEMPTS, isConnectionError } from "./connection";
export type { AppStore } from "./slices/types";

/**
 * Single app store, composed of slices in ./slices. Each slice can read/write the
 * whole store through get()/set(), so cross-slice actions (e.g. undo capture in
 * entry writes, reconnect on connection errors) keep working unchanged.
 */
export const useAppStore = create<AppStore>()((...a) => ({
  ...createConnectionSlice(...a),
  ...createEntrySlice(...a),
  ...createSearchSlice(...a),
  ...createSchemaSlice(...a),
  ...createUndoSlice(...a),
  ...createUiSlice(...a),
}));
