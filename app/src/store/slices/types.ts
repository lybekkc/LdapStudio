import type { StateCreator } from "zustand";
import type { ConnectionSlice } from "./connectionSlice";
import type { EntrySlice } from "./entrySlice";
import type { SchemaSlice } from "./schemaSlice";
import type { SearchSlice } from "./searchSlice";
import type { UiSlice } from "./uiSlice";
import type { UndoSlice } from "./undoSlice";

export type AppStore =
  ConnectionSlice & EntrySlice & SearchSlice & SchemaSlice & UndoSlice & UiSlice;

/** A slice creator with access to the full store via get() */
export type SliceCreator<T> = StateCreator<AppStore, [], [], T>;
