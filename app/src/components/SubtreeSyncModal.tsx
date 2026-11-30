import React, { useMemo, useRef, useState } from "react";
import {
  Alert, App as AntApp, Button, Checkbox, Input, Modal, Progress, Segmented, Select, Space, Table, Tag, Tooltip, Typography,
} from "antd";
import { ArrowRightOutlined, CheckCircleTwoTone, CloseCircleTwoTone } from "@ant-design/icons";
import type { BatchOp, ConnectionProfile, SubtreeRead } from "../types";
import * as api from "../api/commands";
import { useAppStore } from "../store/appStore";
import { mapDnToBase } from "../utils/entryDiff";
import { buildSyncPlan, type PlanItem, type SyncPlan } from "../utils/subtreeSync";

const { Text } = Typography;

const CHUNK = 25;
const READ_LIMIT = 20_000;

const KIND_COLOR: Record<PlanItem["kind"], string> = { add: "green", modify: "orange", delete: "red" };

const toOp = (i: PlanItem): BatchOp =>
  i.kind === "add" ? { kind: "ADD", entry: i.entry }
  : i.kind === "modify" ? { kind: "MODIFY", dn: i.dn, mods: i.mods }
  : { kind: "DELETE", dn: i.dn };

interface Props { open: boolean; onClose: () => void; baseDn: string }

const SubtreeSyncModal: React.FC<Props> = ({ open, onClose, baseDn }) => {
  const { modal, message } = AntApp.useApp();
  const { profiles, activeProfile, serverInfo, writeUnlocked, addModLog, refreshDitTree } = useAppStore();

  const [direction, setDirection] = useState<"push" | "pull">("push");
  const [otherId, setOtherId] = useState<string | undefined>(
    () => profiles.find((p) => p.id !== activeProfile?.id)?.id ?? activeProfile?.id,
  );
  const other = profiles.find((p) => p.id === otherId);
  const [localBase, setLocalBase] = useState(baseDn);
  const [otherBase, setOtherBase] = useState(() => mapDnToBase(baseDn, serverInfo?.activeBaseDn, other?.baseDn));
  const [removeExtraAttrs, setRemoveExtraAttrs] = useState(true);
  const [deleteExtraEntries, setDeleteExtraEntries] = useState(false);
  const [rewriteDnValues, setRewriteDnValues] = useState(true);
  const [ignoreAttrs, setIgnoreAttrs] = useState<string[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [truncated, setTruncated] = useState<string[]>([]);
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [results, setResults] = useState<Record<string, { ok: boolean; error?: string | null }>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const stopRef = useRef(false);

  const activeLabel = activeProfile?.name ?? "This connection";
  const sourceLabel = direction === "push" ? activeLabel : other?.name ?? "?";
  const targetLabel = direction === "push" ? other?.name ?? "?" : activeLabel;
  // null = the active connection
  const targetProfile: ConnectionProfile | null = direction === "push" ? other ?? null : null;
  const targetReadOnly = direction === "push"
    ? !!other?.readOnly && !(other.id === activeProfile?.id && writeUnlocked)
    : !!activeProfile?.readOnly && !writeUnlocked;

  const reset = () => { setPlan(null); setResults({}); setSelected([]); setTruncated([]); setProgress(null); };

  const compare = async () => {
    if (!other) return;
    reset(); setError(null); setLoading(true);
    try {
      const [local, remote] = await Promise.all([
        api.readSubtreeEntries(null, localBase, READ_LIMIT),
        api.readSubtreeEntries(other, otherBase, READ_LIMIT),
      ]);
      const [src, srcBase, tgt, tgtBase]: [SubtreeRead, string, SubtreeRead, string] = direction === "push"
        ? [local, localBase, remote, otherBase]
        : [remote, otherBase, local, localBase];
      if (src.entries.length === 0) throw new Error(`Source base "${srcBase}" not found or empty on ${sourceLabel}`);
      const p = buildSyncPlan(src.entries, tgt.entries, {
        sourceBase: srcBase, targetBase: tgtBase, removeExtraAttrs, deleteExtraEntries, rewriteDnValues, ignoreAttrs,
      });
      setPlan(p);
      setSelected(p.items.map((i) => i.dn));
      setTruncated([src.truncated && sourceLabel, tgt.truncated && targetLabel].filter(Boolean) as string[]);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const apply = async () => {
    if (!plan) return;
    const chosen = new Set(selected);
    const items = plan.items.filter((i) => chosen.has(i.dn) && !results[i.dn]?.ok);
    stopRef.current = false;
    setProgress({ done: 0, total: items.length });
    const server = targetProfile && targetProfile.id !== activeProfile?.id ? targetProfile.name : undefined;
    let failed = 0;
    for (let i = 0; i < items.length && !stopRef.current; i += CHUNK) {
      const chunk = items.slice(i, i + CHUNK);
      let res;
      try {
        res = await api.applyBatch(targetProfile, chunk.map(toOp));
      } catch (e) {
        res = chunk.map(() => ({ ok: false, error: String(e) }));
      }
      const update: typeof results = {};
      chunk.forEach((item, k) => {
        const r = res[k];
        update[item.dn] = r;
        if (!r.ok) failed++;
        addModLog({
          id: crypto.randomUUID(), timestamp: new Date().toISOString(),
          operation: item.kind, dn: item.dn, server, success: r.ok, error: r.error ?? undefined,
          details: `Subtree sync from ${sourceLabel}` + (item.kind === "modify" ? `\n${item.mods.map((m) => `${m.op.toLowerCase()}: ${m.attr}`).join("\n")}` : ""),
        });
      });
      setResults((prev) => ({ ...prev, ...update }));
      setProgress({ done: Math.min(i + CHUNK, items.length), total: items.length });
    }
    if (!targetProfile || targetProfile.id === activeProfile?.id) refreshDitTree();
    if (failed) message.warning(`Sync finished with ${failed} failed operation(s)`);
    else message.success(stopRef.current ? "Sync stopped" : "Sync complete");
  };

  const confirmApply = () => {
    const chosen = new Set(selected);
    const n = (k: PlanItem["kind"]) => plan!.items.filter((i) => i.kind === k && chosen.has(i.dn)).length;
    modal.confirm({
      title: `Apply ${chosen.size} change(s) to ${targetLabel}?`,
      content: (
        <div>
          <div><Tag color="green">{n("add")} add</Tag><Tag color="orange">{n("modify")} modify</Tag><Tag color="red">{n("delete")} delete</Tag></div>
          <div style={{ marginTop: 8 }}>These changes are not added to undo history.</div>
        </div>
      ),
      okText: "Apply",
      okButtonProps: { danger: n("delete") > 0 },
      onOk: () => { void apply(); },
    });
  };

  const counts = useMemo(() => {
    const c = { add: 0, modify: 0, delete: 0 };
    plan?.items.forEach((i) => c[i.kind]++);
    return c;
  }, [plan]);

  const running = !!progress && progress.done < progress.total;

  return (
    <Modal
      open={open}
      onCancel={running ? undefined : onClose}
      closable={!running}
      maskClosable={false}
      width={960}
      title="Sync subtree"
      destroyOnHidden
      footer={[
        running
          ? <Button key="stop" danger onClick={() => { stopRef.current = true; }}>Stop</Button>
          : <Button key="close" onClick={onClose}>Close</Button>,
        <Tooltip key="apply" title={targetReadOnly ? `${targetLabel} is read-only` : undefined}>
          <Button type="primary" danger={counts.delete > 0} disabled={!plan || selected.length === 0 || running || targetReadOnly}
            onClick={confirmApply}>
            Apply {selected.length} change(s)
          </Button>
        </Tooltip>,
      ]}
    >
      <Space direction="vertical" style={{ width: "100%" }} size={8}>
        <Space wrap>
          <Segmented value={direction} onChange={(v) => { setDirection(v as "push" | "pull"); reset(); }}
            options={[{ value: "push", label: "Push (this → other)" }, { value: "pull", label: "Pull (other → this)" }]} />
          <Select style={{ width: 240 }} value={otherId} placeholder="Other profile"
            onChange={(id) => {
              setOtherId(id); reset();
              setOtherBase(mapDnToBase(localBase, serverInfo?.activeBaseDn, profiles.find((p) => p.id === id)?.baseDn));
            }}
            options={profiles.map((p) => ({ value: p.id, label: p.id === activeProfile?.id ? `${p.name} (this connection)` : p.name }))} />
        </Space>

        <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 8, alignItems: "center" }}>
          <Input addonBefore={direction === "push" ? "Source" : "Target"} value={localBase}
            onChange={(e) => { setLocalBase(e.target.value); reset(); }} style={{ fontFamily: "monospace", fontSize: 12 }}
            suffix={<Text type="secondary" style={{ fontSize: 11 }}>{activeLabel}</Text>} />
          <ArrowRightOutlined style={{ transform: direction === "pull" ? "rotate(180deg)" : undefined }} />
          <Input addonBefore={direction === "push" ? "Target" : "Source"} value={otherBase}
            onChange={(e) => { setOtherBase(e.target.value); reset(); }} style={{ fontFamily: "monospace", fontSize: 12 }}
            suffix={<Text type="secondary" style={{ fontSize: 11 }}>{other?.name}</Text>} />
        </div>

        <Space wrap size={16}>
          <Checkbox checked={removeExtraAttrs} onChange={(e) => { setRemoveExtraAttrs(e.target.checked); reset(); }}>
            Remove attributes missing in source
          </Checkbox>
          <Checkbox checked={rewriteDnValues} onChange={(e) => { setRewriteDnValues(e.target.checked); reset(); }}>
            Rewrite DN values to target base
          </Checkbox>
          <Checkbox checked={deleteExtraEntries} onChange={(e) => { setDeleteExtraEntries(e.target.checked); reset(); }}>
            <Text type={deleteExtraEntries ? "danger" : undefined}>Delete target entries missing in source</Text>
          </Checkbox>
        </Space>
        <Space.Compact style={{ width: "100%" }}>
          <Select mode="tags" style={{ width: "100%" }} placeholder="Ignore attributes (e.g. userPassword, pwdChangedTime)"
            value={ignoreAttrs} onChange={(v) => { setIgnoreAttrs(v); reset(); }} tokenSeparators={[",", " "]} />
          <Button type="primary" loading={loading} disabled={!other || !localBase.trim() || !otherBase.trim() || running}
            onClick={() => void compare()}>
            Compare (dry run)
          </Button>
        </Space.Compact>

        {error && <Alert type="error" showIcon message={error} />}
        {truncated.length > 0 && (
          <Alert type="warning" showIcon
            message={`Only the first ${READ_LIMIT.toLocaleString()} entries were read from ${truncated.join(" and ")} — the plan is incomplete.`} />
        )}

        {plan && (
          <>
            <Space>
              <Text strong>{sourceLabel} → {targetLabel}:</Text>
              <Tag color="green">{counts.add} add</Tag>
              <Tag color="orange">{counts.modify} modify</Tag>
              <Tag color="red">{counts.delete} delete</Tag>
              <Tag>{plan.unchanged} unchanged</Tag>
            </Space>
            {progress && <Progress percent={Math.round((progress.done / Math.max(1, progress.total)) * 100)} size="small" />}
            {plan.items.length > 0 && (
              <Table<PlanItem>
                size="small"
                rowKey="dn"
                dataSource={plan.items}
                pagination={{ pageSize: 100, size: "small", hideOnSinglePage: true }}
                scroll={{ y: 320 }}
                rowSelection={{ selectedRowKeys: selected, onChange: setSelected, getCheckboxProps: () => ({ disabled: running }) }}
                expandable={{
                  rowExpandable: (r) => r.kind !== "delete",
                  expandedRowRender: (r) => (
                    <div style={{ fontFamily: "monospace", fontSize: 11 }}>
                      {(r.kind === "add" ? r.entry.attributes : r.kind === "modify" ? r.mods : []).map((m, i) => (
                        <div key={i}>
                          <Text type={m.op === "DELETE" ? "danger" : undefined}>{m.op.toLowerCase()}</Text> {m.attr}
                          {m.values.length > 0 && `: ${m.values.join(" | ")}`}
                        </div>
                      ))}
                      {r.kind !== "delete" && r.skipped.length > 0 && (
                        <Text type="warning">binary attributes not synced: {r.skipped.join(", ")}</Text>
                      )}
                    </div>
                  ),
                }}
                columns={[
                  { title: "", dataIndex: "kind", width: 80, render: (k: PlanItem["kind"]) => <Tag color={KIND_COLOR[k]}>{k}</Tag> },
                  { title: "DN", dataIndex: "dn", render: (dn: string) => <Text style={{ fontSize: 12 }}>{dn}</Text> },
                  {
                    title: "Changes", width: 220, render: (_: unknown, r: PlanItem) => (
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        {r.kind === "modify" ? r.mods.map((m) => m.attr).join(", ")
                          : r.kind === "add" ? `${r.entry.attributes.length} attributes` : ""}
                        {r.kind !== "delete" && r.skipped.length > 0 && <Tag color="gold" style={{ marginLeft: 4 }}>binary skipped</Tag>}
                      </Text>
                    ),
                  },
                  {
                    title: "", width: 40, render: (_: unknown, r: PlanItem) => {
                      const res = results[r.dn];
                      if (!res) return null;
                      return res.ok
                        ? <CheckCircleTwoTone twoToneColor="#52c41a" />
                        : <Tooltip title={res.error}><CloseCircleTwoTone twoToneColor="#ff4d4f" /></Tooltip>;
                    },
                  },
                ]}
              />
            )}
            {plan.items.length === 0 && <Alert type="success" showIcon message="Subtrees are identical — nothing to do." />}
          </>
        )}
      </Space>
    </Modal>
  );
};

export default SubtreeSyncModal;
