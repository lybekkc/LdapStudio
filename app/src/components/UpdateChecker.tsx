import React, { useCallback, useEffect, useRef } from "react";
import { App as AntApp, Button, Progress, Space, Typography } from "antd";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import * as api from "../api/commands";
import { loadPersistedSettings } from "../store/persistence";

const { Text, Paragraph } = Typography;
const NOTIFY_KEY = "app-update";

/**
 * Checks for updates once at startup (main window only, if enabled in settings)
 * and on the `check-updates` app command. Renders nothing itself.
 */
const UpdateChecker: React.FC = () => {
  const { notification, message } = AntApp.useApp();
  const busy = useRef(false);

  const install = useCallback(async (info: api.UpdateInfo) => {
    const render = (pct: number | null) => notification.open({
      key: NOTIFY_KEY, duration: 0, closable: false,
      message: `Installing LDAP Studio ${info.version}…`,
      description: pct === null ? <Text type="secondary">Downloading…</Text> : <Progress percent={pct} size="small" />,
    });
    render(null);
    const unlisten = await listen<{ downloaded: number; total: number | null }>("update-progress", (e) => {
      const { downloaded, total } = e.payload;
      render(total ? Math.min(100, Math.round((downloaded / total) * 100)) : null);
    });
    try {
      await api.installUpdate(); // restarts the app on success
    } catch (e) {
      notification.error({
        key: NOTIFY_KEY, duration: 0, message: "Update failed",
        description: <>
          <Paragraph style={{ marginBottom: 4 }}>{String(e)}</Paragraph>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Packages installed via .deb/.rpm must be updated with the system package manager or from the releases page.
          </Text>
        </>,
      });
    } finally {
      unlisten();
    }
  }, [notification]);

  const check = useCallback(async (manual: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const status = await api.updaterStatus();
      if (!status.enabled) {
        if (manual) message.info(`Automatic updates are not configured for this build (v${status.currentVersion}).`);
        return;
      }
      const info = await api.checkUpdate();
      if (!info) {
        if (manual) message.success(`LDAP Studio ${status.currentVersion} is up to date.`);
        return;
      }
      notification.info({
        key: NOTIFY_KEY, duration: 0, placement: "bottomRight",
        message: `LDAP Studio ${info.version} is available`,
        description: <>
          <Text type="secondary" style={{ fontSize: 12 }}>You have {info.currentVersion}</Text>
          {info.notes && (
            <Paragraph style={{ maxHeight: 160, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12, marginTop: 8 }}>
              {info.notes}
            </Paragraph>
          )}
        </>,
        actions: (
          <Space>
            <Button size="small" onClick={() => notification.destroy(NOTIFY_KEY)}>Later</Button>
            <Button size="small" type="primary" onClick={() => install(info)}>Install &amp; restart</Button>
          </Space>
        ),
      });
    } catch (e) {
      if (manual) message.error(`Update check failed: ${e}`);
      else console.warn("Update check failed:", e);
    } finally {
      busy.current = false;
    }
  }, [install, message, notification]);

  useEffect(() => {
    if (getCurrentWindow().label !== "main") return;
    const t = window.setTimeout(() => {
      loadPersistedSettings().then((s) => { if (s.autoUpdateCheck) void check(false); }).catch(() => {});
    }, 5000);
    return () => window.clearTimeout(t);
  }, [check]);

  useEffect(() => {
    const onCmd = (e: Event) => {
      if ((e as CustomEvent<{ name: string }>).detail?.name === "check-updates") void check(true);
    };
    window.addEventListener("app-command", onCmd);
    return () => window.removeEventListener("app-command", onCmd);
  }, [check]);

  return null;
};

export default UpdateChecker;
