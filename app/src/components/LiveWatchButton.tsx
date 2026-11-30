import React, { useEffect, useState } from "react";
import { Badge, Button, Empty, List, Popover, Select, Space, Switch, Tooltip, Typography } from "antd";
import { EyeOutlined, ReloadOutlined, ClearOutlined } from "@ant-design/icons";
import { useAppStore, isConnectionError } from "../store/appStore";
import * as api from "../api/commands";
import {
  changeAttr, mergeChanges, processPoll, toGeneralizedTime, watchFilter, type LiveChange,
} from "../utils/liveWatch";
import { useT } from "../i18n/useT";

const { Text } = Typography;

/** Window event fired with `LiveChange[]` when entries change on the server. */
export const REMOTE_CHANGE_EVENT = "ldap-remote-change";

const INTERVALS = [5, 10, 30, 60];
const POLL_LIMIT = 500;

/**
 * Polls `(modifyTimestamp>=watermark)` under the active base and reports entries
 * changed by others. Deletions are not visible this way (no tombstones in the DIT).
 */
const LiveWatchButton: React.FC = () => {
  const { serverInfo, selectEntry, refreshDitTree } = useAppStore();
  const t = useT();
  const [enabled, setEnabled]   = useState(false);
  const [interval, setPollSecs] = useState(10);
  const [changes, setChanges]   = useState<LiveChange[]>([]);
  const [unseen, setUnseen]     = useState(0);
  const [error, setError]       = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const base = serverInfo?.activeBaseDn ?? "";
  const attr = changeAttr(serverInfo);

  useEffect(() => {
    if (!enabled || !base) return;
    const seen = new Map<string, string>();
    // Baseline window absorbs moderate clock skew; the watermark then tracks server time.
    let watermark = toGeneralizedTime(new Date(Date.now() - 15 * 60_000));
    let first = true;
    let busy = false;
    let stopped = false;

    const poll = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const hits = await api.quickSearch(base, watchFilter(attr, watermark), POLL_LIMIT, [attr]);
        if (stopped) return;
        setTruncated(hits.length >= POLL_LIMIT);
        const r = processPoll(hits, attr, seen, watermark, first);
        watermark = r.watermark;
        first = false;
        setError(null);
        const recentOwn = new Set(
          useAppStore.getState().modLogs
            .filter((l) => !l.server && Date.now() - Date.parse(l.timestamp) < (interval * 2 + 15) * 1000)
            .map((l) => l.dn.toLowerCase()),
        );
        const foreign = r.changes.filter((c) => !recentOwn.has(c.dn.toLowerCase()));
        if (foreign.length) {
          setChanges((l) => mergeChanges(l, foreign));
          setUnseen((n) => n + foreign.length);
          window.dispatchEvent(new CustomEvent(REMOTE_CHANGE_EVENT, { detail: foreign }));
        }
      } catch (e) {
        if (!isConnectionError(e)) setError(String(e));
      } finally {
        busy = false;
      }
    };

    poll();
    const id = window.setInterval(poll, interval * 1000);
    return () => { stopped = true; window.clearInterval(id); };
  }, [enabled, base, attr, interval]);

  const content = (
    <div style={{ width: 420 }}>
      <Space style={{ marginBottom: 8 }} wrap>
        <Switch size="small" checked={enabled} onChange={(v) => { setEnabled(v); if (!v) setError(null); }} />
        <Text>{t("live.every")}</Text>
        <Select size="small" value={interval} onChange={setPollSecs} style={{ width: 80 }}
          options={INTERVALS.map((s) => ({ value: s, label: `${s} s` }))} />
      </Space>
      <Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 8 }}>
        {t("live.pollsPrefix")} <code>{attr}</code> {t("live.pollsUnder")} <code>{base}</code>. {t("live.pollsSuffix")}
      </Text>
      {error && <Text type="danger" style={{ fontSize: 12, display: "block" }}>{error}</Text>}
      {truncated && <Text type="warning" style={{ fontSize: 12, display: "block" }}>{t("live.truncated", { limit: POLL_LIMIT })}</Text>}
      {changes.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={enabled ? t("live.noChanges") : t("live.offEmpty")} />
      ) : (
        <List
          size="small"
          style={{ maxHeight: 300, overflow: "auto" }}
          dataSource={changes}
          renderItem={(c) => (
            <List.Item style={{ cursor: "pointer", padding: "4px 0" }} onClick={() => selectEntry(c.dn).catch(() => {})}>
              <div style={{ minWidth: 0 }}>
                <Text ellipsis style={{ fontSize: 12, fontFamily: "monospace", display: "block", maxWidth: 400 }}>{c.dn}</Text>
                <Text type="secondary" style={{ fontSize: 11 }}>{new Date(c.at).toLocaleTimeString()} · {c.ts}</Text>
              </div>
            </List.Item>
          )}
        />
      )}
      <Space style={{ marginTop: 8 }}>
        <Button size="small" icon={<ReloadOutlined />} onClick={refreshDitTree}>{t("live.refreshTree")}</Button>
        <Button size="small" icon={<ClearOutlined />} disabled={!changes.length} onClick={() => setChanges([])}>{t("common.clear")}</Button>
      </Space>
    </div>
  );

  return (
    <Popover content={content} title={t("live.title")} trigger="click" placement="bottomRight"
      onOpenChange={(o) => { if (o) setUnseen(0); }}>
      <Tooltip title={enabled ? t("live.on") : t("live.off")}>
        <Badge count={unseen} size="small" offset={[-4, 4]}>
          <Button type="text" size="small" icon={<EyeOutlined />}
            style={{ color: enabled ? "#95de64" : "#ffffffaa" }} />
        </Badge>
      </Tooltip>
    </Popover>
  );
};

export default LiveWatchButton;
