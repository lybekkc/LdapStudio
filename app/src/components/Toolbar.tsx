import React, { Suspense, lazy, useState, useEffect } from "react";
import { Button, Space, Tag, Tooltip, Typography, Popover, Drawer, Form, InputNumber, Switch, Divider, Badge, Select, App as AntApp } from "antd";
import {
  ApiOutlined, DisconnectOutlined, DatabaseOutlined,
  ApartmentOutlined, SearchOutlined, InfoCircleOutlined,
  SettingOutlined, TagsOutlined, LockOutlined, UnlockOutlined,
  LoadingOutlined, WifiOutlined, CloseCircleOutlined,
  DownloadOutlined, UploadOutlined, TableOutlined, HistoryOutlined,
  QuestionCircleOutlined, CopyOutlined, ThunderboltOutlined, DiffOutlined, PlusSquareOutlined,
  DashboardOutlined,
} from "@ant-design/icons";
import { useAppStore } from "../store/appStore";
import LiveWatchButton from "./LiveWatchButton";
import { openNewWindow } from "../api/commands";
import { MAX_RECONNECT_ATTEMPTS } from "../store/appStore";
import UndoHistoryDrawer from "./UndoHistoryDrawer";
import ShortcutsModal from "./ShortcutsModal";
import type { AppTab } from "../types";
import { LdapIcon } from "./LdapIcon";
import { PALETTE_SHORTCUT, dispatchAppCommand } from "./CommandPalette";
import { useT } from "../i18n/useT";
import { LANGUAGES } from "../i18n";

const LdifExportDialog = lazy(() => import("./LdifDialog").then(m => ({ default: m.LdifExportDialog })));
const LdifImportDialog = lazy(() => import("./LdifDialog").then(m => ({ default: m.LdifImportDialog })));
const CsvExportDialog = lazy(() => import("./CsvExportDialog"));
const HelpModal = lazy(() => import("./HelpModal"));
const ServerStatusModal = lazy(() => import("./ServerStatusModal"));
const SubtreeSyncModal = lazy(() => import("./SubtreeSyncModal"));

const { Text } = Typography;
const modKey = navigator.platform.toUpperCase().includes("MAC") ? "⌘" : "Ctrl";

// Stable color per profile name — makes it easy to visually tell environments apart
const TAG_COLORS = ["cyan", "blue", "geekblue", "purple", "magenta", "red", "volcano", "orange", "gold", "lime", "green"];
function profileColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

const Toolbar: React.FC = () => {
  const { modal, message } = AntApp.useApp();
  const {
    connected,
    serverInfo,
    activeTab,
    setActiveTab,
    disconnectFromServer,
    setShowConnectionDialog,
    pageSize, setPageSize,
    showOcBrowser, setShowOcBrowser,
    showOcSearch, setShowOcSearch,
    dateFormat, setDateFormat, autoUpdateCheck, setAutoUpdateCheck,
    language, setLanguage,
    activeProfile,
    writeUnlocked,
    setWriteUnlocked,
    reconnecting,
    reconnectAttempt,
    reconnectIn,
    reconnectFailed,
    cancelReconnect,
    undoHistory,
    historyDrawerOpen,
    setHistoryDrawerOpen,
    clipboardEntry,
    clearEntryClipboard,
    refreshDitTree,
    setActiveBaseDn,
  } = useAppStore();

  const t = useT();
  const [settingsOpen,   setSettingsOpen]   = useState(false);
  const [exportOpen,     setExportOpen]     = useState(false);
  const [importOpen,     setImportOpen]     = useState(false);
  const [csvExportOpen,  setCsvExportOpen]  = useState(false);
  const [shortcutsOpen,  setShortcutsOpen]  = useState(false);
  const [helpOpen,       setHelpOpen]       = useState(false);
  const [statusOpen,     setStatusOpen]     = useState(false);
  const [syncBase,       setSyncBase]       = useState<string | null>(null);

  // Listen for global "show-shortcuts" event (triggered by "?" key)
  useEffect(() => {
    const handler = () => setShortcutsOpen(true);
    window.addEventListener("show-shortcuts", handler);
    return () => window.removeEventListener("show-shortcuts", handler);
  }, []);

  // Dialogs opened from the command palette
  useEffect(() => {
    const handler = (e: Event) => {
      const name = (e as CustomEvent).detail?.name;
      if (name === "ldif-export") setExportOpen(true);
      else if (name === "ldif-import") setImportOpen(true);
      else if (name === "csv-export") setCsvExportOpen(true);
      else if (name === "settings") setSettingsOpen(true);
      else if (name === "shortcuts") setShortcutsOpen(true);
      else if (name === "help") setHelpOpen(true);
      else if (name === "server-status") setStatusOpen(true);
      else if (name === "subtree-sync") {
        const s = useAppStore.getState();
        setSyncBase((e as CustomEvent).detail?.detail ?? s.selectedDn ?? s.serverInfo?.activeBaseDn ?? "");
      }
    };
    window.addEventListener("app-command", handler);
    return () => window.removeEventListener("app-command", handler);
  }, []);

  // F1 opens help
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "F1") { e.preventDefault(); setHelpOpen(true); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Update window title to reflect the active profile
  useEffect(() => {
    if (connected && activeProfile) {
      document.title = `${activeProfile.name} — LDAP Studio`;
    } else {
      document.title = "LDAP Studio";
    }
  }, [connected, activeProfile]);

  const handleUnlock = () => {
    modal.confirm({
      title: t("toolbar.unlockTitle"),
      icon: <UnlockOutlined style={{ color: "#fa8c16" }} />,
      content: (
        <div>
          <p>{t("toolbar.unlockIntro")}</p>
          <p><strong>{activeProfile?.name}</strong> ({activeProfile?.host})</p>
          <p style={{ color: "#d4380d" }}>{t("toolbar.unlockWarning")}</p>
        </div>
      ),
      okText: t("toolbar.unlock"),
      okButtonProps: { danger: true },
      cancelText: t("common.cancel"),
      onOk: () => setWriteUnlocked(true),
    });
  };

  const navItems: { key: AppTab; icon: React.ReactNode; label: string }[] = [
    { key: "browser", icon: <ApartmentOutlined />, label: t("tab.browser") },
    { key: "search",  icon: <SearchOutlined />,    label: t("tab.search") },
    { key: "schema",  icon: <DatabaseOutlined />,  label: t("tab.schema") },
    { key: "compare", icon: <DiffOutlined />,       label: t("tab.compare") },
  ];

  const serverInfoPopover = serverInfo && (
    <div style={{ minWidth: 280 }}>
      {activeProfile && (
        <div style={{ marginBottom: 6 }}>
          <Text type="secondary">{t("server.profile")}</Text>{" "}
          <Tag color={profileColor(activeProfile.name)} style={{ fontWeight: 600 }}>{activeProfile.name}</Tag>
        </div>
      )}
      {activeProfile && (
        <div><Text type="secondary">{t("server.host")}</Text> {activeProfile.host}:{activeProfile.port}</div>
      )}
      <div><Text type="secondary">{t("server.activeBase")}</Text> <Text code style={{ fontSize: 11 }}>{serverInfo.activeBaseDn}</Text></div>
      <div><Text type="secondary">{t("server.vendor")}</Text> {serverInfo.vendorName ?? t("common.unknown")}</div>
      <div><Text type="secondary">{t("server.version")}</Text> {serverInfo.vendorVersion ?? t("common.unknown")}</div>
      <div><Text type="secondary">{t("server.ldapVersions")}</Text> {serverInfo.supportedLdapVersions.join(", ")}</div>
      <div><Text type="secondary">SASL:</Text> {serverInfo.supportedSaslMechanisms.join(", ") || "—"}</div>
      <div><Text type="secondary">{t("server.namingContexts")}</Text></div>
      {serverInfo.namingContexts.map((nc) => (
        <div key={nc} style={{ paddingLeft: 12, marginTop: 2 }}>
          <Text
            code
            style={{
              fontSize: 11,
              cursor: "pointer",
              background: nc === serverInfo.activeBaseDn ? "#1677ff22" : undefined,
              borderColor: nc === serverInfo.activeBaseDn ? "#1677ff" : undefined,
            }}
            onClick={() => { if (nc !== serverInfo.activeBaseDn) setActiveBaseDn(nc); }}
            title={nc === serverInfo.activeBaseDn ? t("server.activeBaseTip") : t("server.switchBaseTip")}
          >
            {nc === serverInfo.activeBaseDn ? "▶ " : ""}{nc}
          </Text>
        </div>
      ))}
      <Button size="small" type="link" icon={<DashboardOutlined />} style={{ paddingLeft: 0, marginTop: 6 }}
        onClick={() => setStatusOpen(true)}>{t("server.statusLink")}</Button>
    </div>
  );

  return (
    <>
    <div
      style={{
        height: 48,
        background: "#001529",
        display: "flex",
        alignItems: "center",
        padding: "0 16px",
        gap: 16,
        flexShrink: 0,
      }}
    >
      {/* Logo */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
        <LdapIcon size={22} style={{ color: "#38bdf8", flexShrink: 0 }} />
        <Text strong style={{ color: "#fff", fontSize: 15 }}>
          LDAP Studio
        </Text>
      </div>

      <div style={{ width: 1, height: 24, background: "#ffffff30" }} />

      {/* Nav tabs */}
      <Space>
        {navItems.map((item) => (
          <Button
            key={item.key}
            type={activeTab === item.key ? "primary" : "text"}
            icon={item.icon}
            onClick={() => setActiveTab(item.key)}
            disabled={!connected}
            style={{ color: connected ? (activeTab === item.key ? undefined : "#ffffffaa") : "#ffffff40" }}
          >
            {item.label}
          </Button>
        ))}
      </Space>

      <div style={{ flex: 1 }} />

      {/* LDIF Import / Export */}
      {connected && (
        <Space size={4}>
          <Tooltip title={t("toolbar.exportLdif")}>
            <Button type="text" size="small" icon={<DownloadOutlined />}
              onClick={() => setExportOpen(true)} style={{ color: "#ffffffaa" }} />
          </Tooltip>
          <Tooltip title={t("toolbar.exportCsv")}>
            <Button type="text" size="small" icon={<TableOutlined />}
              onClick={() => setCsvExportOpen(true)} style={{ color: "#ffffffaa" }} />
          </Tooltip>
          <Tooltip title={t("toolbar.importLdif")}>
            <Button type="text" size="small" icon={<UploadOutlined />}
              onClick={() => setImportOpen(true)} style={{ color: "#ffffffaa" }} />
          </Tooltip>
          <Tooltip title={t("toolbar.history", { count: undoHistory.length, shortcut: `${modKey}+H` })}>
            <Badge count={undoHistory.length} size="small" offset={[-4, 4]}>
              <Button type="text" size="small" icon={<HistoryOutlined />}
                onClick={() => setHistoryDrawerOpen(true)} style={{ color: "#ffffffaa" }} />
            </Badge>
          </Tooltip>
          {clipboardEntry && (
            <Tooltip title={
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{t("toolbar.clipboard", { shortcut: `${modKey}+V` })}</div>
                <div style={{ fontFamily: "monospace", fontSize: 11, wordBreak: "break-all" }}>
                  {clipboardEntry.sourceDn}
                </div>
                <div style={{ fontSize: 11, marginTop: 2, opacity: 0.8 }}>
                  {clipboardEntry.objectClasses.join(", ")}
                </div>
                <div style={{ fontSize: 11, marginTop: 4 }}>
                  <span
                    style={{ cursor: "pointer", textDecoration: "underline" }}
                    onClick={clearEntryClipboard}
                  >
                    {t("toolbar.clearClipboard")}
                  </span>
                </div>
              </div>
            }>
              <Badge dot color="#faad14" offset={[-4, 4]}>
                <Button
                  type="text" size="small" icon={<CopyOutlined />}
                  style={{ color: "#faad14" }}
                />
              </Badge>
            </Tooltip>
          )}
        </Space>
      )}

      <Tooltip title={t("toolbar.newWindow", { shortcut: `${modKey}+Shift+N` })}>
        <Button
          type="text"
          icon={<PlusSquareOutlined />}
          onClick={() => openNewWindow().catch((e) => message.error(t("toolbar.newWindowError", { error: String(e) })))}
          style={{ color: "#ffffffaa" }}
        />
      </Tooltip>

      {/* Settings button */}
      <Tooltip title={t("common.settings")}>
        <Button
          type="text"
          icon={<SettingOutlined />}
          onClick={() => setSettingsOpen(true)}
          style={{ color: "#ffffffaa" }}
        />
      </Tooltip>

      {/* Command palette */}
      <Tooltip title={t("toolbar.palette", { shortcut: PALETTE_SHORTCUT })}>
        <Button
          type="text"
          icon={<ThunderboltOutlined />}
          onClick={() => dispatchAppCommand("palette")}
          style={{ color: "#ffffffaa" }}
        />
      </Tooltip>

      {/* Keyboard shortcuts */}
      <Tooltip title={t("toolbar.shortcuts")}>
        <Button
          type="text"
          icon={<QuestionCircleOutlined />}
          onClick={() => setShortcutsOpen(true)}
          style={{ color: "#ffffffaa" }}
        />
      </Tooltip>

      {/* Help */}
      <Tooltip title={t("toolbar.help")}>
        <Button
          type="text"
          icon={<span style={{ fontSize: 14 }}>📖</span>}
          onClick={() => setHelpOpen(true)}
          style={{ color: "#ffffffaa" }}
        />
      </Tooltip>

      {/* Connection status */}
      {connected && serverInfo ? (
        <Space>
          {/* Read-only / write-unlocked indicator */}
          {activeProfile?.readOnly && (
            writeUnlocked ? (
              <Tooltip title={t("toolbar.writeActiveTip")}>
                <Tag
                  color="warning"
                  icon={<UnlockOutlined />}
                  style={{ cursor: "pointer" }}
                  onClick={() => setWriteUnlocked(false)}
                >
                  {t("toolbar.writeActive")}
                </Tag>
              </Tooltip>
            ) : (
              <Tooltip title={t("toolbar.readOnlyTip")}>
                <Tag
                  color="default"
                  icon={<LockOutlined />}
                  style={{ cursor: "pointer", color: "#fff", background: "#722ed1", borderColor: "#722ed1" }}
                  onClick={handleUnlock}
                >
                  {t("toolbar.readOnly")}
                </Tag>
              </Tooltip>
            )
          )}

          {/* Profile name — colored badge, primary identity indicator */}
          {activeProfile && (
            <Tooltip title={`${activeProfile.host}:${activeProfile.port} — ${serverInfo.activeBaseDn}`}>
              <Tag
                color={profileColor(activeProfile.name)}
                style={{ fontWeight: 600, fontSize: 12, cursor: "default", userSelect: "none" }}
              >
                {activeProfile.name}
              </Tag>
            </Tooltip>
          )}

          <LiveWatchButton key={serverInfo.activeBaseDn} />
          <Popover
            content={serverInfoPopover}
            title={t("toolbar.serverInfo")}
            trigger="click"
            placement="bottomRight"
          >
            <Tooltip title={t("toolbar.serverDetails")}>
              <Button type="text" size="small" icon={<InfoCircleOutlined />} style={{ color: "#ffffffaa" }} />
            </Tooltip>
          </Popover>
          <Tooltip title={t("common.disconnect")}>
            <Button
              type="text"
              icon={<DisconnectOutlined />}
              danger
              onClick={disconnectFromServer}
              style={{ color: "#ff7875" }}
            />
          </Tooltip>
        </Space>
      ) : (
        <Tooltip title={t("toolbar.connectTip")}>
          <Button type="primary" icon={<ApiOutlined />} onClick={() => setShowConnectionDialog(true)}>
            {t("common.connect")}
          </Button>
        </Tooltip>
      )}

      {/* ── Settings Drawer ──────────────────────────────────────────────────── */}
      <Drawer
        title={<span><SettingOutlined style={{ marginRight: 8 }} />{t("common.settings")}</span>}
        placement="right"
        width={320}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      >
        <Form layout="vertical" size="small">

          <Divider orientation="left" style={{ fontSize: 12, color: "#888" }}>{t("settings.searchNav")}</Divider>

          <Form.Item label={t("settings.pageSize")}>
            <InputNumber
              min={10}
              max={10000}
              step={50}
              value={pageSize}
              onChange={(v) => { if (v && v > 0) setPageSize(v); }}
              style={{ width: "100%" }}
            />
            <Text type="secondary" style={{ fontSize: 11 }}>
              {t("settings.pageSizeHelp")}
            </Text>
          </Form.Item>

          <Divider orientation="left" style={{ fontSize: 12, color: "#888" }}>{t("settings.ocDisplay")}</Divider>

          <Form.Item>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <TagsOutlined style={{ color: "#1677ff" }} />
                <span>{t("settings.ocBrowser")}</span>
              </span>
              <Switch checked={showOcBrowser} onChange={setShowOcBrowser} />
            </div>
            <Text type="secondary" style={{ fontSize: 11, display: "block", marginTop: 4 }}>
              {t("settings.ocBrowserHelp")}
            </Text>
          </Form.Item>

          <Form.Item>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <TagsOutlined style={{ color: "#1677ff" }} />
                <span>{t("settings.ocSearch")}</span>
              </span>
              <Switch checked={showOcSearch} onChange={setShowOcSearch} />
            </div>
            <Text type="secondary" style={{ fontSize: 11, display: "block", marginTop: 4 }}>
              {t("settings.ocSearchHelp")}
            </Text>
          </Form.Item>

          <Divider orientation="left" style={{ fontSize: 12, color: "#888" }}>{t("settings.dateTime")}</Divider>

          <Form.Item label={t("settings.dateFormat")}>
            <Select
              value={dateFormat}
              onChange={setDateFormat}
              style={{ width: "100%" }}
              options={[
                { value: "DD.MM.YYYY HH:mm:ss", label: `DD.MM.YYYY HH:mm:ss (${t("settings.dateNorwegian")})` },
                { value: "YYYY-MM-DD HH:mm:ss", label: "YYYY-MM-DD HH:mm:ss (ISO)" },
                { value: "MM/DD/YYYY HH:mm:ss", label: `MM/DD/YYYY HH:mm:ss (${t("settings.dateUS")})` },
                { value: "DD.MM.YYYY", label: `DD.MM.YYYY (${t("settings.dateOnly")})` },
                { value: "YYYY-MM-DD", label: `YYYY-MM-DD (${t("settings.dateOnlyIso")})` },
              ]}
            />
            <Text type="secondary" style={{ fontSize: 11, display: "block", marginTop: 4 }}>
              {t("settings.dateFormatHelp")}
            </Text>
          </Form.Item>

          <Divider orientation="left" style={{ fontSize: 12, color: "#888" }}>{t("settings.language")}</Divider>

          <Form.Item label={t("settings.languageLabel")}>
            <Select
              value={language}
              onChange={setLanguage}
              style={{ width: "100%" }}
              options={LANGUAGES.map((l) => ({ value: l.value, label: l.value === "auto" ? t("settings.languageAuto") : l.label }))}
            />
          </Form.Item>

          <Divider orientation="left" style={{ fontSize: 12, color: "#888" }}>{t("settings.updates")}</Divider>

          <Form.Item label={t("settings.autoUpdate")}>
            <Space>
              <Switch checked={autoUpdateCheck} onChange={setAutoUpdateCheck} />
              <Button size="small" onClick={() => dispatchAppCommand("check-updates")}>
                {t("settings.checkNow")}
              </Button>
            </Space>
          </Form.Item>

        </Form>

        <div style={{ marginTop: 24, padding: "12px", background: "#f6ffed", border: "1px solid #b7eb8f", borderRadius: 6 }}>
          <Text style={{ fontSize: 11, color: "#52c41a" }}>
            {t("settings.autoSaved")}
          </Text>
        </div>
      </Drawer>

    </div>

    {/* ── Reconnect banner ───────────────────────────────────────────────────── */}
    {(reconnecting || reconnectFailed) && (
      <div style={{
        display: "flex", alignItems: "center", gap: 10,
        padding: "5px 16px", flexShrink: 0,
        background: reconnectFailed ? "#fff1f0" : "#fffbe6",
        borderBottom: `1px solid ${reconnectFailed ? "#ffa39e" : "#ffe58f"}`,
      }}>
        {reconnectFailed ? (
          <>
            <CloseCircleOutlined style={{ color: "#cf1322", fontSize: 14 }} />
            <Text style={{ fontSize: 12, color: "#cf1322" }}>
              {t("toolbar.reconnectFailed")}
            </Text>
            <Button
              size="small"
              type="primary"
              icon={<ApiOutlined />}
              onClick={() => setShowConnectionDialog(true)}
              style={{ marginLeft: 8 }}
            >
              {t("toolbar.connectManually")}
            </Button>
          </>
        ) : (
          <>
            <LoadingOutlined style={{ color: "#d46b08", fontSize: 14 }} spin />
            <Text style={{ fontSize: 12, color: "#d46b08" }}>
              <strong>{t("toolbar.networkLost")}</strong>
              {" "}{t("toolbar.reconnecting", { attempt: reconnectAttempt, max: MAX_RECONNECT_ATTEMPTS })}
              {reconnectIn > 0 && t("toolbar.reconnectNext", { secs: reconnectIn })}
            </Text>
            <Tooltip title={t("toolbar.cancelReconnect")}>
              <Button
                size="small"
                icon={<WifiOutlined />}
                onClick={cancelReconnect}
                style={{ marginLeft: 8 }}
              >
                {t("common.cancel")}
              </Button>
            </Tooltip>
          </>
        )}
      </div>
    )}

    {/* LDIF dialogs */}
    <Suspense fallback={null}>
      {exportOpen && <LdifExportDialog open onClose={() => setExportOpen(false)} />}
      {importOpen && <LdifImportDialog open onClose={() => setImportOpen(false)} onImported={refreshDitTree} />}
      {csvExportOpen && <CsvExportDialog open onClose={() => setCsvExportOpen(false)} />}
      {helpOpen && <HelpModal open onClose={() => setHelpOpen(false)} />}
      {statusOpen && <ServerStatusModal open onClose={() => setStatusOpen(false)} />}
      {syncBase !== null && <SubtreeSyncModal open baseDn={syncBase} onClose={() => setSyncBase(null)} />}
    </Suspense>
    <UndoHistoryDrawer open={historyDrawerOpen} onClose={() => setHistoryDrawerOpen(false)} />
    <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </>
  );
};

export default Toolbar;
