import type { ClipboardEntry, ConnectionProfile, ServerInfo } from "../../types";
import * as api from "../../api/commands";
import {
  MAX_RECONNECT_ATTEMPTS, RECONNECT_DELAYS, clearKeepalive, clearReconnectTimers,
  isConnectionError, timers,
} from "../connection";
import {
  loadPersistedProfiles, loadPersistedSettings, loadProfileSearches, persistProfiles, secureProfile,
} from "../persistence";
import { broadcast, onRemoteChange } from "../sync";
import { setWindowTitle } from "../windowTitle";
import type { SliceCreator } from "./types";

export interface ConnectionSlice {
  connected: boolean;
  connecting: boolean;
  serverInfo: ServerInfo | null;
  profiles: ConnectionProfile[];
  connectionError: string | null;
  activeProfile: ConnectionProfile | null;
  writeUnlocked: boolean;
  setWriteUnlocked: (v: boolean) => void;

  // Auto-reconnect
  reconnecting: boolean;
  reconnectAttempt: number;   // current attempt (1-based), 0 = idle
  reconnectIn: number;        // seconds until next retry
  reconnectFailed: boolean;   // true after all attempts exhausted
  triggerReconnect: () => void;
  cancelReconnect:  () => void;
  startKeepalive:   () => void;
  stopKeepalive:    () => void;

  initApp: () => Promise<void>;
  connectToServer: (profile: ConnectionProfile) => Promise<void>;
  disconnectFromServer: () => Promise<void>;
  /** Switch the active base DN without reconnecting */
  setActiveBaseDn: (dn: string) => Promise<void>;

  loadProfiles: () => Promise<void>;
  saveProfile: (p: ConnectionProfile) => Promise<void>;
  removeProfile: (id: string) => Promise<void>;
}

export const createConnectionSlice: SliceCreator<ConnectionSlice> = (set, get) => ({
  connected: false,
  connecting: false,
  serverInfo: null,
  profiles: [],
  connectionError: null,
  activeProfile: null,
  writeUnlocked: false,

  reconnecting: false,
  reconnectAttempt: 0,
  reconnectIn: 0,
  reconnectFailed: false,


  initApp: async () => {
    onRemoteChange((kind, profileId, data) => {
      if (kind === "clipboard") { set({ clipboardEntry: data as ClipboardEntry }); return; }
      if (kind === "profiles") { void get().loadProfiles(); return; }
      if (profileId !== get().activeProfile?.id) return;
      if (kind === "undo") void get().loadUndoHistory();
      else void loadProfileSearches(profileId!).then((savedSearches) => set({ savedSearches }));
    }).catch((e) => console.warn("store-sync listen failed:", e));
    try {
      const [profiles, settings] = await Promise.all([
        loadPersistedProfiles(),
        loadPersistedSettings(),
      ]);
      set({ profiles,
            pageSize: settings.pageSize,
            showOcBrowser: settings.showOcBrowser,
            showOcSearch: settings.showOcSearch,
            dateFormat: settings.dateFormat,
            autoUpdateCheck: settings.autoUpdateCheck,
            language: settings.language,
            browserSplitSize: settings.browserSplitSize,
            searchSplitSize: settings.searchSplitSize,
            lastExportDir: settings.lastExportDir,
            lastImportDir: settings.lastImportDir,
      });
      await api.setPageSize(settings.pageSize);
    } catch (e) {
      console.warn("Could not load persisted data:", e);
    }
  },

  connectToServer: async (profile) => {
    set({ connecting: true, connectionError: null });
    try {
      const info = await api.connect(profile);
      set({ connected: true, serverInfo: info, showConnectionDialog: false,
            activeProfile: profile, writeUnlocked: false,
            reconnecting: false, reconnectAttempt: 0,
            reconnectFailed: false, reconnectIn: 0 });
      get().startKeepalive();
      setWindowTitle(profile.name);
      // Load per-profile undo history and saved searches
      await get().loadUndoHistory();
      const searches = await loadProfileSearches(profile.id);
      set({ savedSearches: searches });
    } catch (e) {
      set({ connectionError: String(e) });
    } finally {
      set({ connecting: false });
    }
  },

  disconnectFromServer: async () => {
    clearReconnectTimers();
    clearKeepalive();
    await api.disconnect().catch(() => {});
    setWindowTitle(null);
    set({
      connected: false,
      serverInfo: null,
      selectedDn: null,
      selectedEntry: null,
      schema: null,
      searchResults: [],
      showConnectionDialog: true,
      activeProfile: null,
      writeUnlocked: false,
      lastDeletedDn: null,
      reconnecting: false,
      reconnectAttempt: 0,
      reconnectFailed: false,
      reconnectIn: 0,
      undoHistory: [],
      savedSearches: [],
    });
  },

  setWriteUnlocked: (v) => set({ writeUnlocked: v }),

  triggerReconnect: () => {
    if (get().reconnecting) return;                    // already in progress
    const profile = get().activeProfile;
    if (!profile) return;                              // no profile to reconnect with

    clearReconnectTimers();
    set({ connected: false, reconnecting: true, reconnectAttempt: 0,
          reconnectFailed: false, reconnectIn: 0 });

    // Inner recursive function — runs inside the store closure
    const attempt = (n: number) => {
      if (n >= MAX_RECONNECT_ATTEMPTS) {
        clearReconnectTimers();
        set({ reconnecting: false, reconnectFailed: true });
        return;
      }

      const delaySecs = RECONNECT_DELAYS[n];
      set({ reconnectAttempt: n + 1, reconnectIn: delaySecs });

      // Countdown display
      let remaining = delaySecs;
      clearReconnectTimers();
      timers.countdownInterval = setInterval(() => {
        remaining -= 1;
        set({ reconnectIn: remaining });
        if (remaining <= 0) {
          clearInterval(timers.countdownInterval!);
          timers.countdownInterval = null;
        }
      }, 1000);

      timers.reconnectTimeout = setTimeout(async () => {
        clearInterval(timers.countdownInterval!);
        timers.countdownInterval = null;
        set({ reconnectIn: 0 });

        const currentProfile = get().activeProfile;
        if (!currentProfile) { set({ reconnecting: false }); return; }

        try {
          const info = await api.connect(currentProfile);
          set({ connected: true, serverInfo: info,
                reconnecting: false, reconnectAttempt: 0,
                reconnectFailed: false, reconnectIn: 0 });
          clearReconnectTimers();
          get().startKeepalive();

          // Refresh selected entry if one was selected
          const dn = get().selectedDn;
          if (dn) {
            get().selectEntry(dn).catch(() => {});
          }
        } catch {
          attempt(n + 1);
        }
      }, delaySecs * 1000);
    };

    attempt(0);
  },

  cancelReconnect: () => {
    clearReconnectTimers();
    set({ reconnecting: false, reconnectAttempt: 0, reconnectIn: 0 });
  },

  startKeepalive: () => {
    clearKeepalive();
    timers.keepaliveInterval = setInterval(async () => {
      if (!get().connected || get().reconnecting) return;
      try {
        await api.ping();
      } catch (e) {
        if (isConnectionError(e)) {
          get().triggerReconnect();
        }
      }
    }, 30_000); // every 30 seconds
  },

  stopKeepalive: () => {
    clearKeepalive();
  },

  setActiveBaseDn: async (dn) => {
    await api.setActiveBaseDn(dn);
    set((s) => ({
      serverInfo: s.serverInfo ? { ...s.serverInfo, activeBaseDn: dn } : s.serverInfo,
      // Reset DIT tree and search state so they reload under the new base
      ditTreeVersion: s.ditTreeVersion + 1,
      selectedDn: null,
      selectedEntry: null,
    }));
  },

  loadProfiles: async () => {
    const profiles = await loadPersistedProfiles();
    set({ profiles });
  },

  saveProfile: async (input) => {
    if (input.auth.kind !== "SIMPLE_BIND") {
      await api.deleteProfilePassword(input.id).catch((e) => console.warn("Could not remove keychain entry:", e));
    }
    const p = await secureProfile(input);
    const current = await loadPersistedProfiles();
    const existing = current.findIndex((x) => x.id === p.id);
    const updated =
      existing >= 0
        ? current.map((x) => (x.id === p.id ? p : x))
        : [...current, p];
    set({ profiles: updated });
    await persistProfiles(updated);
    broadcast("profiles");
  },

  removeProfile: async (id) => {
    const updated = (await loadPersistedProfiles()).filter((p) => p.id !== id);
    set({ profiles: updated });
    await persistProfiles(updated);
    broadcast("profiles");
    await api.deleteProfilePassword(id).catch((e) => console.warn("Could not remove keychain entry:", e));
  },
});
