import React, { useEffect, useMemo, useRef, useState } from "react";
import { Input, Modal, Typography, App as AntApp, Tag } from "antd";
import type { InputRef } from "antd";
import {
  ApartmentOutlined, SearchOutlined, TagsOutlined, DiffOutlined, StarOutlined,
  ApiOutlined, DisconnectOutlined, PlusSquareOutlined, HistoryOutlined, DownloadOutlined,
  UploadOutlined, TableOutlined, SettingOutlined, QuestionCircleOutlined, ReloadOutlined,
  FileTextOutlined, AimOutlined, LockOutlined, UnlockOutlined,
  DashboardOutlined, BranchesOutlined, CloudDownloadOutlined,
} from "@ant-design/icons";
import { useAppStore } from "../store/appStore";
import * as api from "../api/commands";
import { fuzzyScore } from "../utils/fuzzy";
import { escapeValue } from "../utils/ldapFilter";
import type { LdapEntry } from "../types";
import { useT } from "../i18n/useT";

const { Text } = Typography;

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

const isMac = navigator.platform.toUpperCase().includes("MAC");
export const PALETTE_SHORTCUT = isMac ? "⌘K" : "Ctrl+K";

/** Fire a named UI command handled by a component that owns the dialog. */
export function dispatchAppCommand(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent("app-command", { detail: { name, detail } }));
}

const looksLikeDn = (s: string) => /^[a-z][\w-]*=[^,]+(,[a-z][\w-]*=[^,]+)*$/i.test(s.trim());

const CommandPalette: React.FC = () => {
  const { message } = AntApp.useApp();
  const {
    connected, serverInfo, profiles, activeProfile, savedSearches, writeUnlocked,
    setActiveTab, selectEntry, connectToServer, disconnectFromServer,
    setHistoryDrawerOpen, refreshDitTree, setWriteUnlocked,
  } = useAppStore();

  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [hits, setHits] = useState<LdapEntry[]>([]);
  const inputRef = useRef<InputRef>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onCmd = (e: Event) => {
      if ((e as CustomEvent).detail?.name === "palette") setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("app-command", onCmd);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("app-command", onCmd);
    };
  }, []);

  useEffect(() => {
    if (open) { setQuery(""); setActive(0); setHits([]); }
  }, [open]);

  // Debounced directory lookup for entries matching the query
  useEffect(() => {
    const q = query.trim();
    const base = serverInfo?.activeBaseDn;
    if (!open || !connected || !base || q.length < 2 || looksLikeDn(q)) { setHits([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      const v = escapeValue(q);
      const filter = `(|(cn=*${v}*)(uid=*${v}*)(mail=*${v}*)(displayName=*${v}*)(ou=*${v}*)(sAMAccountName=*${v}*))`;
      try {
        const r = await api.quickSearch(base, filter, 15);
        if (!cancelled) setHits(r);
      } catch {
        if (!cancelled) setHits([]);
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, open, connected, serverInfo?.activeBaseDn]);

  const goToDn = (dn: string) => {
    setActiveTab("browser");
    void selectEntry(dn);
  };

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    if (connected) {
      list.push(
        { id: "tab-browser", group: t("palette.groupNavigate"), label: t("palette.goBrowser"), hint: isMac ? "⌘1" : "Ctrl+1", icon: <ApartmentOutlined />, run: () => setActiveTab("browser") },
        { id: "tab-search", group: t("palette.groupNavigate"), label: t("palette.goSearch"), hint: isMac ? "⌘2" : "Ctrl+2", icon: <SearchOutlined />, run: () => setActiveTab("search") },
        { id: "tab-schema", group: t("palette.groupNavigate"), label: t("palette.goSchema"), hint: isMac ? "⌘3" : "Ctrl+3", icon: <TagsOutlined />, run: () => setActiveTab("schema") },
        { id: "tab-compare", group: t("palette.groupNavigate"), label: t("palette.goCompare"), icon: <DiffOutlined />, run: () => setActiveTab("compare") },
      );
      for (const s of savedSearches) {
        list.push({
          id: `saved-${s.id}`, group: t("palette.groupSaved"), label: s.name, hint: s.filter,
          icon: <StarOutlined />,
          run: () => { setActiveTab("search"); dispatchAppCommand("run-saved-search", s.id); },
        });
      }
      list.push(
        { id: "refresh", group: t("palette.groupActions"), label: t("palette.refresh"), hint: "F5", icon: <ReloadOutlined />, run: () => refreshDitTree() },
        { id: "history", group: t("palette.groupActions"), label: t("palette.history"), hint: isMac ? "⌘H" : "Ctrl+H", icon: <HistoryOutlined />, run: () => setHistoryDrawerOpen(true) },
        { id: "ldif-export", group: t("palette.groupActions"), label: t("palette.exportLdif"), icon: <DownloadOutlined />, run: () => dispatchAppCommand("ldif-export") },
        { id: "ldif-import", group: t("palette.groupActions"), label: t("palette.importLdif"), icon: <UploadOutlined />, run: () => dispatchAppCommand("ldif-import") },
        { id: "check-updates", group: t("palette.groupActions"), label: t("palette.checkUpdates"), icon: <CloudDownloadOutlined />, run: () => dispatchAppCommand("check-updates") },
        { id: "subtree-sync", group: t("palette.groupActions"), label: t("palette.subtreeSync"), icon: <BranchesOutlined />, run: () => dispatchAppCommand("subtree-sync") },
        { id: "server-status", group: t("palette.groupActions"), label: t("palette.serverStatus"), icon: <DashboardOutlined />, run: () => dispatchAppCommand("server-status") },
        { id: "csv-export", group: t("palette.groupActions"), label: t("palette.exportCsv"), icon: <TableOutlined />, run: () => dispatchAppCommand("csv-export") },
      );
      if (activeProfile?.readOnly) {
        list.push(writeUnlocked
          ? { id: "lock", group: t("palette.groupActions"), label: t("palette.lock"), icon: <LockOutlined />, run: () => setWriteUnlocked(false) }
          : { id: "unlock", group: t("palette.groupActions"), label: t("palette.unlock"), icon: <UnlockOutlined />, run: () => setWriteUnlocked(true) });
      }
      list.push({ id: "disconnect", group: t("palette.groupConnection"), label: t("common.disconnect"), icon: <DisconnectOutlined />, run: () => disconnectFromServer() });
    }
    for (const p of profiles) {
      if (connected && p.id === activeProfile?.id) continue;
      list.push({
        id: `profile-${p.id}`, group: t("palette.groupConnection"), label: t("palette.connectTo", { name: p.name }),
        hint: `${p.host}:${p.port}`, icon: <ApiOutlined />,
        run: async () => {
          try { await connectToServer(p); } catch (e) { message.error(String(e)); }
        },
      });
    }
    list.push(
      { id: "new-window", group: t("palette.groupApp"), label: t("palette.newWindow"), hint: isMac ? "⇧⌘N" : "Ctrl+Shift+N", icon: <PlusSquareOutlined />, run: () => { void api.openNewWindow(); } },
      { id: "settings", group: t("palette.groupApp"), label: t("common.settings"), icon: <SettingOutlined />, run: () => dispatchAppCommand("settings") },
      { id: "shortcuts", group: t("palette.groupApp"), label: t("palette.shortcuts"), hint: "?", icon: <QuestionCircleOutlined />, run: () => dispatchAppCommand("shortcuts") },
      { id: "help", group: t("palette.groupApp"), label: t("common.help"), hint: "F1", icon: <QuestionCircleOutlined />, run: () => dispatchAppCommand("help") },
    );
    return list;
  }, [connected, profiles, activeProfile, savedSearches, writeUnlocked, setActiveTab,
      refreshDitTree, setHistoryDrawerOpen, setWriteUnlocked, disconnectFromServer, connectToServer, message, t]);

  const items = useMemo<Command[]>(() => {
    const q = query.trim();
    const out: Command[] = [];
    if (connected && looksLikeDn(q)) {
      out.push({ id: "goto-dn", group: t("palette.groupEntries"), label: q, hint: t("palette.openDn"), icon: <AimOutlined />, run: () => goToDn(q) });
    }
    for (const e of hits) {
      const name = e.attributes.find((a) => /^(displayName|cn)$/i.test(a.name))?.values[0];
      out.push({
        id: `dn-${e.dn}`, group: t("palette.groupEntries"), label: name ?? e.dn.split(",")[0], hint: e.dn,
        icon: <FileTextOutlined />, run: () => goToDn(e.dn),
      });
    }
    const scored = commands
      .map((c) => ({ c, s: fuzzyScore(q, `${c.label} ${c.group}`) }))
      .filter((x) => x.s !== null);
    if (q) scored.sort((a, b) => b.s! - a.s!);
    return [...scored.map((x) => x.c), ...out];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commands, hits, query, connected, t]);

  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const execute = (c: Command | undefined) => {
    if (!c) return;
    setOpen(false);
    void c.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); execute(items[active]); }
  };

  let lastGroup = "";
  return (
    <Modal
      open={open}
      onCancel={() => setOpen(false)}
      footer={null}
      closable={false}
      width={560}
      style={{ top: 80 }}
      styles={{ body: { padding: 0 } }}
      afterOpenChange={(o) => o && inputRef.current?.focus()}
      destroyOnHidden
    >
      <Input
        ref={inputRef}
        size="large"
        variant="borderless"
        placeholder={connected ? t("palette.placeholderConnected") : t("palette.placeholder")}
        prefix={<SearchOutlined style={{ color: "#999" }} />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        style={{ borderBottom: "1px solid #f0f0f0", borderRadius: 0, padding: "10px 14px" }}
      />
      <div ref={listRef} style={{ maxHeight: 400, overflowY: "auto", padding: "4px 0" }}>
        {items.length === 0 && (
          <Text type="secondary" style={{ display: "block", padding: 16, textAlign: "center" }}>{t("palette.noMatches")}</Text>
        )}
        {items.map((c, idx) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <React.Fragment key={c.id}>
              {header && (
                <div style={{ padding: "6px 14px 2px", fontSize: 11, color: "#999", textTransform: "uppercase", letterSpacing: 0.5 }}>
                  {header}
                </div>
              )}
              <div
                data-idx={idx}
                onMouseMove={() => setActive(idx)}
                onClick={() => execute(c)}
                style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "6px 14px", cursor: "pointer",
                  background: idx === active ? "#e6f4ff" : undefined,
                }}
              >
                <span style={{ color: "#1677ff", width: 16 }}>{c.icon}</span>
                <span style={{ flex: "0 1 auto", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.label}</span>
                <span style={{ flex: 1 }} />
                {c.hint && (
                  c.id.startsWith("dn-") || c.id.startsWith("saved-") || c.id.startsWith("profile-")
                    ? <Text type="secondary" style={{ fontSize: 11, maxWidth: 260 }} ellipsis>{c.hint}</Text>
                    : <Tag style={{ margin: 0, fontSize: 11 }}>{c.hint}</Tag>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </Modal>
  );
};

export default CommandPalette;
