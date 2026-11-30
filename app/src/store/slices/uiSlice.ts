import type { AppTab, LogTab, ModLogEntry, SearchLogEntry } from "../../types";
import type { LangSetting } from "../../i18n";
import * as api from "../../api/commands";
import { DEFAULT_DATE_FORMAT, persistSettings, settingsOf } from "../persistence";
import type { SliceCreator } from "./types";

export interface UiSlice {
  activeTab: AppTab;
  showConnectionDialog: boolean;
  setActiveTab: (tab: AppTab) => void;
  setShowConnectionDialog: (show: boolean) => void;
  historyDrawerOpen: boolean;
  setHistoryDrawerOpen: (open: boolean) => void;

  // ─── Persisted settings ────────────────────────────────────────────────────
  pageSize: number;
  setPageSize: (size: number) => Promise<void>;
  showOcBrowser: boolean;
  showOcSearch: boolean;
  dateFormat: string;
  autoUpdateCheck: boolean;
  setShowOcBrowser: (v: boolean) => Promise<void>;
  setShowOcSearch: (v: boolean) => Promise<void>;
  setDateFormat: (fmt: string) => void;
  setAutoUpdateCheck: (on: boolean) => void;
  language: LangSetting;
  setLanguage: (lang: LangSetting) => void;
  browserSplitSize: number;
  searchSplitSize: number;
  setBrowserSplitSize: (size: number) => Promise<void>;
  setSearchSplitSize: (size: number) => Promise<void>;
  lastExportDir: string;
  lastImportDir: string;
  setLastExportDir: (dir: string) => Promise<void>;
  setLastImportDir: (dir: string) => Promise<void>;

  // ─── Log panel ──────────────────────────────────────────────────────────────
  searchLogs: SearchLogEntry[];
  modLogs: ModLogEntry[];
  logPanelOpen: boolean;
  logPanelHeight: number;
  activeLogTab: LogTab;
  addSearchLog: (entry: SearchLogEntry) => void;
  addModLog: (entry: ModLogEntry) => void;
  clearSearchLogs: () => void;
  clearModLogs: () => void;
  setLogPanelOpen: (open: boolean) => void;
  setLogPanelHeight: (h: number) => void;
  setActiveLogTab: (tab: LogTab) => void;
}

export const createUiSlice: SliceCreator<UiSlice> = (set, get) => ({
  activeTab: "browser",
  showConnectionDialog: true,
  historyDrawerOpen: false,

  pageSize: 100,
  showOcBrowser: true,
  showOcSearch: true,
  dateFormat: DEFAULT_DATE_FORMAT,
  autoUpdateCheck: true,
  language: "auto",
  browserSplitSize: 300,
  searchSplitSize: 360,
  lastExportDir: "",
  lastImportDir: "",

  searchLogs: [],
  modLogs: [],
  logPanelOpen: false,
  logPanelHeight: 180,
  activeLogTab: "search",

  setActiveTab: (tab: AppTab) => set({ activeTab: tab }),
  setShowConnectionDialog: (show) => set({ showConnectionDialog: show }),
  setHistoryDrawerOpen: (open) => set({ historyDrawerOpen: open }),

  setPageSize: async (size) => {
    set({ pageSize: size });
    await api.setPageSize(size);
    await persistSettings(settingsOf(get()));
  },

  setShowOcBrowser: async (v) => {
    set({ showOcBrowser: v });
    await persistSettings(settingsOf(get()));
  },

  setShowOcSearch: async (v) => {
    set({ showOcSearch: v });
    await persistSettings(settingsOf(get()));
  },

  setBrowserSplitSize: async (size) => {
    set({ browserSplitSize: size });
    await persistSettings(settingsOf(get()));
  },

  setSearchSplitSize: async (size) => {
    set({ searchSplitSize: size });
    await persistSettings(settingsOf(get()));
  },

  setLastExportDir: async (dir) => {
    set({ lastExportDir: dir });
    await persistSettings(settingsOf(get()));
  },

  setLastImportDir: async (dir) => {
    set({ lastImportDir: dir });
    await persistSettings(settingsOf(get()));
  },

  setDateFormat: (fmt) => {
    set({ dateFormat: fmt });
    void persistSettings(settingsOf(get()));
  },

  setAutoUpdateCheck: (on) => {
    set({ autoUpdateCheck: on });
    void persistSettings(settingsOf(get()));
  },

  setLanguage: (lang) => {
    set({ language: lang });
    void persistSettings(settingsOf(get()));
  },

  addSearchLog: (entry) => set((s) => ({ searchLogs: [...s.searchLogs, entry] })),
  addModLog:    (entry) => set((s) => ({ modLogs:    [...s.modLogs,    entry] })),
  clearSearchLogs: () => set({ searchLogs: [] }),
  clearModLogs:    () => set({ modLogs:    [] }),
  setLogPanelOpen:   (open) => set({ logPanelOpen: open }),
  setLogPanelHeight: (h)    => set({ logPanelHeight: h }),
  setActiveLogTab:   (tab)  => set({ activeLogTab: tab }),
});
