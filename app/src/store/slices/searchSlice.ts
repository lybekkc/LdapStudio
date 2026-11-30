import type { LdapEntry, SavedSearch, SearchRunOptions } from "../../types";
import * as api from "../../api/commands";
import { isConnectionError } from "../connection";
import { loadProfileSearches, saveProfileSearches } from "../persistence";
import { broadcast } from "../sync";
import type { SliceCreator } from "./types";
import { sortEntries, type SearchSort } from "../../utils/searchSort";

export interface SearchSlice {
  searchResults: LdapEntry[];
  searchLoading: boolean;
  searchHasMore: boolean;
  searchPage: number;
  searchTotal: number;
  searchError: string | null;
  searchSort: SearchSort | null;
  /** True when the server did not sort and results were sorted locally (loaded pages only) */
  searchSortedLocally: boolean;
  setSearchSort: (sort: SearchSort | null) => Promise<void>;
  // last search params (needed for next-page calls)
  _lastBase:   string;
  _lastFilter: string;
  _lastScope:  string;
  _lastOpts:   SearchRunOptions | undefined;

  runSearch: (base: string, filter: string, scope: string, opts?: SearchRunOptions) => Promise<void>;
  loadNextPage: () => Promise<void>;
  cancelSearch: () => Promise<void>;

  savedSearches: SavedSearch[];
  saveSearch: (s: SavedSearch) => Promise<void>;
  removeSavedSearch: (id: string) => Promise<void>;
}

export const createSearchSlice: SliceCreator<SearchSlice> = (set, get) => ({
  searchResults: [],
  searchLoading: false,
  searchHasMore: false,
  searchPage: 0,
  searchTotal: 0,
  searchError: null,
  searchSort: null,
  searchSortedLocally: false,
  _lastBase: "", _lastFilter: "", _lastScope: "sub", _lastOpts: undefined,
  savedSearches: [],


  runSearch: async (base, filter, scope, opts?) => {
    const t0 = Date.now();
    set({ searchLoading: true, searchResults: [], searchHasMore: false,
          searchPage: 0, searchTotal: 0, searchError: null, searchSortedLocally: false,
          _lastBase: base, _lastFilter: filter, _lastScope: scope, _lastOpts: opts });
    try {
      const sort = get().searchSort;
      const r = await api.searchPage(base, filter, scope, get().pageSize, withSort(opts, sort));
      const local = !!sort && r.sorted !== true;
      set({ searchResults: local ? sortEntries(r.entries, sort!) : r.entries,
            searchSortedLocally: local,
            searchHasMore: r.hasMore,
            searchPage: r.page, searchTotal: r.total });
      get().addSearchLog({
        id: crypto.randomUUID(), timestamp: new Date().toISOString(),
        baseDn: base, filter, scope,
        resultCount: r.total, durationMs: Date.now() - t0,
      });
    } catch (e) {
      if (isConnectionError(e)) get().triggerReconnect();
      else if (!String(e).includes("avbrutt")) {
        const err = String(e);
        set({ searchError: err });
        get().addSearchLog({
          id: crypto.randomUUID(), timestamp: new Date().toISOString(),
          baseDn: base, filter, scope, durationMs: Date.now() - t0, error: err,
        });
      }
    } finally {
      set({ searchLoading: false });
    }
  },

  loadNextPage: async () => {
    const { _lastBase: base, _lastFilter: filter, _lastScope: scope, _lastOpts: opts,
            searchResults, pageSize } = get();
    if (!base) return;
    set({ searchLoading: true });
    try {
      const sort = get().searchSort;
      const r = await api.searchNextPage(base, filter, scope, pageSize, withSort(opts, sort));
      const merged = [...searchResults, ...r.entries];
      const local = !!sort && r.sorted !== true;
      set({
        searchResults: local ? sortEntries(merged, sort!) : merged,
        searchSortedLocally: local,
        searchHasMore: r.hasMore,
        searchPage:    r.page,
        searchTotal:   r.total,
      });
    } catch (e) {
      if (!String(e).includes("avbrutt")) throw e;
    } finally {
      set({ searchLoading: false });
    }
  },

  setSearchSort: async (sort) => {
    set({ searchSort: sort });
    const { _lastBase, _lastFilter, _lastScope, _lastOpts } = get();
    if (_lastBase) await get().runSearch(_lastBase, _lastFilter, _lastScope, _lastOpts);
  },

  cancelSearch: async () => {
    await api.cancelSearch().catch(() => {});
  },

  saveSearch: async (s) => {
    const profileId = get().activeProfile?.id;
    if (!profileId) return;
    const current = await loadProfileSearches(profileId);
    const exists = current.findIndex((x) => x.id === s.id);
    const updated = exists >= 0
      ? current.map((x) => (x.id === s.id ? s : x))
      : [...current, s];
    set({ savedSearches: updated });
    await saveProfileSearches(profileId, updated);
    broadcast("searches", profileId);
  },

  removeSavedSearch: async (id) => {
    const profileId = get().activeProfile?.id;
    if (!profileId) return;
    const updated = (await loadProfileSearches(profileId)).filter((s) => s.id !== id);
    set({ savedSearches: updated });
    await saveProfileSearches(profileId, updated);
    broadcast("searches", profileId);
  },
});

function withSort(opts: SearchRunOptions | undefined, sort: SearchSort | null): SearchRunOptions | undefined {
  if (!sort) return opts;
  return { ...opts, sortBy: sort.attr, sortDesc: sort.desc };
}
