import React, { useEffect, useMemo, useRef, useState } from "react";
import { AutoComplete, Input, Select, Button, Typography, Empty, Spin, Tooltip, Popover, Splitter, Switch, InputNumber, Alert, Badge } from "antd";
import { SearchOutlined, ApartmentOutlined, FilterOutlined, QuestionCircleOutlined, StarOutlined, StarFilled, DeleteOutlined, StopOutlined, SettingOutlined, TagsOutlined, EditOutlined, SlidersOutlined, CheckSquareOutlined, BuildOutlined, SortAscendingOutlined, SortDescendingOutlined } from "@ant-design/icons";
import { useAppStore } from "../store/appStore";
import type { SavedSearch } from "../types";
import { buildFilterOptions, FilterBuilder, useEscapeGuard } from "./FilterInput";
import { validateFilter } from "../utils/ldapFilter";
import EntryDetails from "./EntryDetails";
import { MiniDitTree } from "./search/MiniDitTree";
import { ResultList } from "./search/ResultList";
import { FilterHelp } from "./search/FilterHelp";
import { SaveSearchModal } from "./search/SaveSearchModal";
import BulkModifyModal from "./search/BulkModifyModal";
import { type AdvancedState, DEFAULT_ADVANCED, isDefaultAdvanced, advancedToRunOptions, AdvancedOptionsModal, savedSearchToRunOptions } from "./search/advancedOptions";

const { Text } = Typography;

// ─── SearchView ───────────────────────────────────────────────────────────────

const SearchView: React.FC = () => {
  const {
    serverInfo, runSearch, loadNextPage, cancelSearch,
    searchResults, searchLoading, searchHasMore, searchPage, searchTotal, searchError, pageSize,
    selectEntry, connected, selectedDn, schema,
    savedSearches, saveSearch, removeSavedSearch, setPageSize,
    showOcSearch, setShowOcSearch,
    searchSplitSize, setSearchSplitSize,
    activeProfile, writeUnlocked,
    searchSort, searchSortedLocally, setSearchSort,
  } = useAppStore();
  const isReadOnly = (activeProfile?.readOnly === true) && !writeUnlocked;

  const [base, setBase]               = useState(selectedDn ?? serverInfo?.activeBaseDn ?? "");
  const [filter, setFilter]           = useState("(objectClass=*)");
  const filterError = useMemo(() => (filter.trim() ? validateFilter(filter) : null), [filter]);
  const filterEscapeGuard             = useEscapeGuard();
  const [scope, setScope]             = useState("sub");
  const [pickerOpen, setPickerOpen]   = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [helpOpen, setHelpOpen]       = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [editingSearch, setEditingSearch] = useState<SavedSearch | null>(null);
  const [activeDn, setActiveDn]       = useState<string | null>(null);
  const [pageSizePopover, setPageSizePopover] = useState(false);
  const [pageSizeDraft,   setPageSizeDraft]   = useState<number>(pageSize);
  const [advancedOpen,    setAdvancedOpen]    = useState(false);
  const [advancedOpts,    setAdvancedOpts]    = useState<AdvancedState>(DEFAULT_ADVANCED);
  const selectingFromResults          = useRef(false);
  const [selectMode, setSelectMode]   = useState(false);
  const [checked, setChecked]         = useState<Set<string>>(new Set());
  const lastCheckedIdx                = useRef<number | null>(null);
  const [bulkOpen, setBulkOpen]       = useState(false);
  const sortOptions = useMemo(() => {
    const names = new Set<string>(["dn"]);
    for (const e of searchResults.slice(0, 200)) for (const a of e.attributes) names.add(a.name);
    return [...names].sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n }));
  }, [searchResults]);

  // Drop selections that are no longer in the result list (new search)
  useEffect(() => {
    setChecked((prev) => {
      if (prev.size === 0) return prev;
      const present = new Set(searchResults.map((e) => e.dn));
      const next = new Set([...prev].filter((dn) => present.has(dn)));
      return next.size === prev.size ? prev : next;
    });
    lastCheckedIdx.current = null;
  }, [searchResults]);

  const toggleChecked = (idx: number, value: boolean, shift: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      const from = shift && lastCheckedIdx.current !== null ? Math.min(lastCheckedIdx.current, idx) : idx;
      const to   = shift && lastCheckedIdx.current !== null ? Math.max(lastCheckedIdx.current, idx) : idx;
      for (let i = from; i <= to; i++) {
        const dn = searchResults[i]?.dn;
        if (dn) { if (value) next.add(dn); else next.delete(dn); }
      }
      return next;
    });
    lastCheckedIdx.current = idx;
  };

  // Only update base DN from tree navigation — NOT when clicking a search result
  useEffect(() => {
    if (selectingFromResults.current) {
      selectingFromResults.current = false;
      return;
    }
    if (selectedDn) setBase(selectedDn);
  }, [selectedDn]);

  // Reset base DN when server changes (new connection)
  useEffect(() => {
    if (serverInfo?.activeBaseDn) setBase(serverInfo.activeBaseDn);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverInfo?.activeBaseDn]);

  const handleSearch = () => {
    if (!base || !filter) return;
    setActiveDn(null);
    runSearch(base, filter, scope, advancedToRunOptions(advancedOpts));
  };

  const handleApplySaved = (s: SavedSearch) => {
    setBase(s.baseDn);
    setFilter(s.filter);
    setScope(s.scope);
    setActiveDn(null);
    const opts = savedSearchToRunOptions(s);
    runSearch(s.baseDn, s.filter, s.scope, opts);
  };

  // Saved searches launched from the command palette
  useEffect(() => {
    const handler = (e: Event) => {
      const { name, detail } = (e as CustomEvent).detail ?? {};
      if (name !== "run-saved-search") return;
      const s = savedSearches.find((x) => x.id === detail);
      if (s) handleApplySaved(s);
    };
    window.addEventListener("app-command", handler);
    return () => window.removeEventListener("app-command", handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSearches]);

  const handleSave = async (s: SavedSearch) => {
    await saveSearch(s);
    setSaveModalOpen(false);
    setEditingSearch(null);
  };

  const handleSelect = (dn: string) => {
    selectingFromResults.current = true;
    setActiveDn(dn);
    selectEntry(dn);
  };

  const handlePickDn = (dn: string) => {
    setBase(dn);
    setPickerOpen(false);
  };

  // Modal initial values: editing existing search OR new from current fields
  const modalInitial = editingSearch
    ? editingSearch
    : { filter, baseDn: base, scope };

  if (!connected) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Not connected" style={{ marginTop: 80 }} />;
  }

  return (
    <>
    <Splitter style={{ height: "100%" }} onResizeEnd={(sizes) => setSearchSplitSize(sizes[0])}>

      {/* ── LEFT: controls + result list ─────────────────────────────────── */}
      <Splitter.Panel
        defaultSize={searchSplitSize}
        min={260}
        max="60%"
        style={{ display: "flex", flexDirection: "column", overflow: "hidden", borderRight: "1px solid #f0f0f0" }}
      >

        {/* Search controls */}
        <div style={{ padding: "10px 12px", background: "#fafafa", borderBottom: "1px solid #f0f0f0", flexShrink: 0 }}>

          {/* Base DN row */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 6 }}>
            <Text style={{ fontSize: 11, color: "#888", whiteSpace: "nowrap" }}>Base DN</Text>
            <Input
              value={base}
              onChange={(e) => setBase(e.target.value)}
              size="small"
              style={{ flex: 1 }}
              placeholder="dc=example,dc=com"
            />
            <Popover
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              trigger="click"
              placement="bottomLeft"
              title={<span style={{ fontSize: 12 }}><ApartmentOutlined style={{ marginRight: 6 }} />Select base DN</span>}
              content={<MiniDitTree onSelect={handlePickDn} />}
              overlayStyle={{ width: 340 }}
            >
              <Tooltip title="Browse tree">
                <Button size="small" icon={<ApartmentOutlined />} />
              </Tooltip>
            </Popover>
          </div>

          {/* Scope + Filter row */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 6 }}>
            <Text style={{ fontSize: 11, color: "#888", whiteSpace: "nowrap" }}>Scope</Text>
            <Select
              value={scope}
              onChange={setScope}
              size="small"
              style={{ width: 110 }}
              options={[
                { value: "base", label: "Base" },
                { value: "one",  label: "One level" },
                { value: "sub",  label: "Subtree" },
              ]}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <Text style={{ fontSize: 11, color: "#888", whiteSpace: "nowrap" }}>Filter</Text>
            <AutoComplete
              value={filter}
              onChange={filterEscapeGuard.guard(setFilter)}
              {...({ onKeyDownCapture: filterEscapeGuard.onKeyDownCapture } as any)}
              options={buildFilterOptions(filter, schema)}
              style={{ flex: 1 }}
              size="small"
              onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
              placeholder="(objectClass=*)"
              filterOption={false}
              status={filterError ? "error" : undefined}
              title={filterError ?? undefined}
            />
            <Popover
              open={builderOpen}
              onOpenChange={setBuilderOpen}
              trigger="click"
              placement="bottomLeft"
              title={<span style={{ fontSize: 12 }}><FilterOutlined style={{ marginRight: 6 }} />Filter builder</span>}
              content={
                <FilterBuilder
                  schema={schema}
                  currentFilter={filter}
                  enterpriseBaseOid={activeProfile?.enterpriseBaseOid ?? null}
                  onUpdate={(f) => setFilter(f)}
                  onCommit={(f) => { setFilter(f); setBuilderOpen(false); }}
                />
              }
              overlayStyle={{ width: 580 }}
            >
              <Tooltip title="Build filter">
                <Button size="small" icon={<FilterOutlined />} />
              </Tooltip>
            </Popover>
            <Popover
              open={helpOpen}
              onOpenChange={setHelpOpen}
              trigger="click"
              placement="bottomRight"
              title={<span style={{ fontSize: 12 }}><QuestionCircleOutlined style={{ marginRight: 6 }} />LDAP Filter hjelp</span>}
              content={
                <FilterHelp
                  onUse={(f) => { setFilter(f); setHelpOpen(false); }}
                />
              }
              overlayStyle={{ width: 440 }}
            >
              <Tooltip title="Show examples and syntax">
                <Button size="small" icon={<QuestionCircleOutlined />} />
              </Tooltip>
            </Popover>
          </div>

          <div style={{ display: "flex", gap: 4, marginTop: 8 }}>
            {searchLoading ? (
              <Button danger icon={<StopOutlined />} size="small" style={{ flex: 1 }} onClick={cancelSearch}>
                Cancel search
              </Button>
            ) : (
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch} size="small" style={{ flex: 1 }}>
                Search
              </Button>
            )}
            <Popover
              open={pageSizePopover}
              onOpenChange={(open) => {
                setPageSizePopover(open);
                if (open) setPageSizeDraft(pageSize);
              }}
              trigger="click"
              placement="bottom"
              title="Results per page"
              content={
                <div style={{ display: "flex", flexDirection: "column", gap: 8, width: 180 }}>
                  <InputNumber
                    min={10}
                    max={10000}
                    step={50}
                    value={pageSizeDraft}
                    onChange={(v) => { if (v) setPageSizeDraft(v); }}
                    onPressEnter={() => {
                      if (pageSizeDraft > 0) { setPageSize(pageSizeDraft); setPageSizePopover(false); }
                    }}
                    style={{ width: "100%" }}
                    autoFocus
                  />
                  <Button
                    type="primary"
                    size="small"
                    block
                    onClick={() => {
                      if (pageSizeDraft > 0) { setPageSize(pageSizeDraft); setPageSizePopover(false); }
                    }}
                  >
                    Apply
                  </Button>
                </div>
              }
            >
              <Tooltip title={`Page size: ${pageSize} — click to change`}>
                <Button size="small" icon={<SettingOutlined />} />
              </Tooltip>
            </Popover>
            <Tooltip title="Save search (⭐)">
              <Button
                size="small"
                icon={<StarOutlined />}
                onClick={() => { setEditingSearch(null); setSaveModalOpen(true); }}
                disabled={!filter}
              />
            </Tooltip>
            <Tooltip title={isDefaultAdvanced(advancedOpts) ? "Advanced search options" : "Advanced options active"}>
              <Badge dot={!isDefaultAdvanced(advancedOpts)} offset={[-2, 2]}>
                <Button
                  size="small"
                  icon={<SlidersOutlined />}
                  onClick={() => setAdvancedOpen(true)}
                  type={isDefaultAdvanced(advancedOpts) ? "default" : "primary"}
                  ghost={!isDefaultAdvanced(advancedOpts)}
                />
              </Badge>
            </Tooltip>
          </div>
        </div>

        {/* ── Saved searches ────────────────────────────────── */}
        {savedSearches.length > 0 && (
          <div style={{ borderBottom: "1px solid #f0f0f0", flexShrink: 0 }}>
            <div style={{ padding: "4px 12px", background: "#fffbe6", borderBottom: "1px solid #ffe58f", display: "flex", alignItems: "center", gap: 6 }}>
              <StarFilled style={{ color: "#faad14", fontSize: 11 }} />
              <Text style={{ fontSize: 11, color: "#888" }}>Saved searches</Text>
            </div>
            {savedSearches.map((s) => (
              <div
                key={s.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "5px 12px",
                  borderBottom: "1px solid #f5f5f5",
                  gap: 6,
                  cursor: "pointer",
                }}
                onClick={() => handleApplySaved(s)}
              >
                <StarFilled style={{ color: "#faad14", fontSize: 11, flexShrink: 0 }} />
                <div style={{ flex: 1, overflow: "hidden" }}>
                  <Text strong style={{ fontSize: 12, display: "block" }}>{s.name}</Text>
                  <Text type="secondary" style={{ fontSize: 10, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.baseDn} · {s.scope}
                  </Text>
                  <Text code style={{ fontSize: 10, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.filter}
                  </Text>
                </div>
                <Tooltip title="Edit">
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={(e) => { e.stopPropagation(); setEditingSearch(s); setSaveModalOpen(true); }}
                    style={{ flexShrink: 0 }}
                  />
                </Tooltip>
                <Tooltip title="Delete">
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={(e) => { e.stopPropagation(); removeSavedSearch(s.id); }}
                    style={{ flexShrink: 0 }}
                  />
                </Tooltip>
              </div>
            ))}
          </div>
        )}

        {/* Results list */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          {searchLoading && searchResults.length === 0 ? (
            <div style={{ display: "flex", justifyContent: "center", padding: 32 }}>
              <Spin tip="Searching…" />
            </div>
          ) : searchError ? (
            <Alert
              type="error"
              showIcon
              message="Search error"
              description={searchError}
              style={{ margin: 12 }}
            />
          ) : searchResults.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="No results"
              style={{ marginTop: 40 }}
            />
          ) : (
            <>
              {/* Paging summary bar */}
              <div style={{ padding: "4px 12px", background: "#f5f5f5", borderBottom: "1px solid #f0f0f0", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <Text type="secondary" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
                    <span style={{ fontWeight: 600, color: "#1677ff" }}>{searchResults.length}</span>
                    {" "}vist{searchPage > 1 ? ` — side ${searchPage}` : ""}
                    {searchTotal > searchResults.length ? ` / ${searchTotal} totalt` : ""}
                  </Text>
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Tooltip title={searchSortedLocally
                    ? "Server did not sort — only loaded results are sorted locally"
                    : "Sort results (server-side when supported)"}>
                    <span style={{ display: "flex", alignItems: "center" }}>
                      <Select
                        size="small"
                        allowClear
                        showSearch
                        placeholder="Sort…"
                        variant="borderless"
                        value={searchSort?.attr}
                        options={sortOptions}
                        style={{ width: 120, fontSize: 11 }}
                        status={searchSortedLocally ? "warning" : undefined}
                        onChange={(attr?: string) =>
                          setSearchSort(attr ? { attr, desc: searchSort?.desc ?? false } : null)}
                      />
                      {searchSort && (
                        <Button
                          size="small"
                          type="text"
                          icon={searchSort.desc ? <SortDescendingOutlined /> : <SortAscendingOutlined />}
                          onClick={() => setSearchSort({ ...searchSort, desc: !searchSort.desc })}
                        />
                      )}
                    </span>
                  </Tooltip>
                  {searchHasMore && (
                    <Button
                      size="small"
                      type="link"
                      loading={searchLoading}
                      onClick={loadNextPage}
                      style={{ fontSize: 11, padding: 0 }}
                    >
                      Last neste side ({pageSize}) →
                    </Button>
                  )}
                  <Tooltip title={selectMode ? "Exit selection mode" : "Select entries for bulk modify"}>
                    <Button
                      size="small"
                      type={selectMode ? "primary" : "text"}
                      icon={<CheckSquareOutlined />}
                      onClick={() => { setSelectMode(!selectMode); setChecked(new Set()); }}
                    />
                  </Tooltip>
                  <Tooltip title={showOcSearch ? "Hide object classes" : "Show object classes"}>
                    <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#888" }}>
                      <TagsOutlined style={{ fontSize: 11 }} />
                      <Switch size="small" checked={showOcSearch} onChange={setShowOcSearch} />
                    </span>
                  </Tooltip>
                </span>
              </div>
              {selectMode && (
                <div style={{ padding: "4px 12px", borderBottom: "1px solid #f0f0f0", display: "flex", alignItems: "center", gap: 6 }}>
                  <Text style={{ fontSize: 11 }}>{checked.size} selected</Text>
                  <Button size="small" type="link" style={{ fontSize: 11, padding: 0 }}
                    onClick={() => setChecked(new Set(searchResults.map((e) => e.dn)))}>
                    All
                  </Button>
                  <Button size="small" type="link" style={{ fontSize: 11, padding: 0 }} disabled={checked.size === 0}
                    onClick={() => setChecked(new Set())}>
                    None
                  </Button>
                  <div style={{ flex: 1 }} />
                  <Tooltip title={isReadOnly ? "Profile is read-only — unlock writes first" : "Modify all selected entries"}>
                    <Button size="small" type="primary" icon={<BuildOutlined />}
                      disabled={checked.size === 0 || isReadOnly}
                      onClick={() => setBulkOpen(true)}>
                      Bulk modify…
                    </Button>
                  </Tooltip>
                </div>
              )}
              <ResultList
                entries={searchResults}
                activeDn={activeDn}
                showOc={showOcSearch}
                selectMode={selectMode}
                checked={checked}
                hasMore={searchHasMore}
                loading={searchLoading}
                onSelect={handleSelect}
                onCheck={toggleChecked}
                onLoadMore={loadNextPage}
              />
            </>
          )}
        </div>
      </Splitter.Panel>

      {/* ── RIGHT: entry details ──────────────────────────────────────────── */}
      <Splitter.Panel style={{ overflow: "hidden" }}>
        {activeDn ? (
          <EntryDetails />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Click a result to view attributes"
            style={{ marginTop: 80 }}
          />
        )}
      </Splitter.Panel>
    </Splitter>

      {/* ── Save / Edit search modal ──────────────────────────────────────── */}
      <SaveSearchModal
        key={editingSearch ? `edit-${editingSearch.id}` : "new"}
        open={saveModalOpen}
        initial={modalInitial}
        schema={schema}
        onSave={handleSave}
        onCancel={() => { setSaveModalOpen(false); setEditingSearch(null); }}
      />

      {bulkOpen && (
        <BulkModifyModal
          dns={searchResults.map((e) => e.dn).filter((dn) => checked.has(dn))}
          onClose={() => setBulkOpen(false)}
        />
      )}

      {/* ── Advanced one-off search options modal ─────────────────────────── */}
      <AdvancedOptionsModal
        open={advancedOpen}
        value={advancedOpts}
        onOk={(s) => { setAdvancedOpts(s); setAdvancedOpen(false); }}
        onCancel={() => setAdvancedOpen(false)}
      />
    </>
  );
};

export default SearchView;
