import React, { useEffect, useMemo, useState } from "react";
import { Modal, Select, Input, Button, Table, Tag, Space, Switch, Alert, Typography, Tooltip, App as AntApp } from "antd";
import { DiffOutlined, ImportOutlined } from "@ant-design/icons";
import { useAppStore } from "../../store/appStore";
import { SENSITIVE_ATTRS } from "../../store/persistence";
import * as api from "../../api/commands";
import { diffEntries, isApplicable, mapDnToBase, modsToMatchRemote, type AttrDiff, type DiffStatus } from "../../utils/entryDiff";
import type { LdapEntry } from "../../types";

const { Text } = Typography;

const STATUS_TAG: Record<DiffStatus, { color: string; label: string }> = {
  equal:      { color: "default", label: "Equal" },
  changed:    { color: "orange",  label: "Differs" },
  onlyLocal:  { color: "blue",    label: "Only here" },
  onlyRemote: { color: "green",   label: "Only there" },
};

const MODIFY_LABEL: Record<Exclude<DiffStatus, "equal">, string> = {
  changed: "replace", onlyLocal: "delete", onlyRemote: "add",
};

function renderValues(attr: string, values: string[]) {
  if (values.length === 0) return <Text type="secondary">—</Text>;
  if (SENSITIVE_ATTRS.has(attr.toLowerCase())) return <Text type="secondary">•••••• ({values.length})</Text>;
  return (
    <div style={{ maxHeight: 120, overflow: "auto" }}>
      {values.map((v, i) => (
        <div key={i} style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-all" }}>{v}</div>
      ))}
    </div>
  );
}

interface Props {
  open: boolean;
  entry: LdapEntry;
  readOnly: boolean;
  onClose: () => void;
}

const CompareEntryModal: React.FC<Props> = ({ open, entry, readOnly, onClose }) => {
  const { message, modal } = AntApp.useApp();
  const { profiles, activeProfile, serverInfo, modifyEntry, selectedEntry } = useAppStore();

  const [profileId, setProfileId] = useState<string | undefined>(
    () => profiles.find((p) => p.id !== activeProfile?.id)?.id ?? activeProfile?.id,
  );
  const profile = profiles.find((p) => p.id === profileId);
  const [dn, setDn] = useState(entry.dn);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [remote, setRemote] = useState<LdapEntry | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [showEqual, setShowEqual] = useState(false);
  const [showOperational, setShowOperational] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  // Suggest the same DN re-rooted under the other profile's base DN
  useEffect(() => {
    setDn(mapDnToBase(entry.dn, serverInfo?.activeBaseDn, profile?.baseDn));
    setRemote(undefined);
    setError(null);
  }, [profileId, entry.dn]);

  // The local side must reflect the latest entry (e.g. after applying changes)
  const local = selectedEntry?.dn === entry.dn ? selectedEntry : entry;

  const diffs = useMemo(() => (remote ? diffEntries(local, remote) : []), [local, remote]);
  const visible = diffs.filter((d) => (showEqual || d.status !== "equal") && (showOperational || !d.isOperational));
  const counts = useMemo(() => {
    const c = { changed: 0, onlyLocal: 0, onlyRemote: 0 };
    for (const d of diffs) if (!d.isOperational && d.status !== "equal") c[d.status]++;
    return c;
  }, [diffs]);

  const runCompare = async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    try {
      const r = await api.fetchRemoteEntry(profile, dn.trim());
      setRemote(r);
      setSelected([]);
    } catch (e) {
      setError(String(e));
      setRemote(undefined);
    } finally {
      setLoading(false);
    }
  };

  const apply = () => {
    const mods = modsToMatchRemote(diffs, new Set(selected));
    if (mods.length === 0) return;
    modal.confirm({
      title: `Apply ${mods.length} change(s) to this entry?`,
      width: 560,
      content: (
        <div>
          <Text type="secondary" style={{ fontSize: 12 }}>{local.dn}</Text>
          <pre style={{ fontSize: 12, maxHeight: 260, overflow: "auto", background: "#fafafa", padding: 8, marginTop: 8 }}>
            {mods.map((m) => `${m.op.toLowerCase()}: ${m.attr}${m.values.length ? ` (${m.values.length} value${m.values.length > 1 ? "s" : ""})` : ""}`).join("\n")}
          </pre>
          <Text type="secondary" style={{ fontSize: 12 }}>The change can be undone from the operation history.</Text>
        </div>
      ),
      okText: "Apply",
      onOk: async () => {
        setApplying(true);
        try {
          await modifyEntry(local.dn, mods);
          message.success(`${mods.length} change(s) applied`);
          setSelected([]);
        } catch (e) {
          message.error(`Apply failed: ${e}`);
        } finally {
          setApplying(false);
        }
      },
    });
  };

  const columns = [
    {
      title: "Attribute", dataIndex: "name", width: 180,
      render: (name: string, d: AttrDiff) => (
        <Space size={4}>
          <Text strong={d.status !== "equal"} style={{ fontSize: 12 }}>{name}</Text>
          {d.isRdn && <Tooltip title="Naming attribute — use Rename to change it"><Tag style={{ fontSize: 10 }}>RDN</Tag></Tooltip>}
          {d.isOperational && <Tag style={{ fontSize: 10 }}>op</Tag>}
        </Space>
      ),
    },
    { title: `This server (${activeProfile?.name ?? ""})`, render: (_: unknown, d: AttrDiff) => renderValues(d.name, d.local) },
    { title: `Other (${profile?.name ?? ""})`, render: (_: unknown, d: AttrDiff) => renderValues(d.name, d.remote) },
    {
      title: "Status", width: 110,
      render: (_: unknown, d: AttrDiff) => <Tag color={STATUS_TAG[d.status].color}>{STATUS_TAG[d.status].label}</Tag>,
    },
  ];

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={1000}
      title={<Space><DiffOutlined />Compare entry with another server</Space>}
      footer={[
        <Button key="close" onClick={onClose}>Close</Button>,
        <Tooltip key="apply" title={readOnly ? "Read-only — unlock writes in the toolbar first" : "Make the selected attributes on this entry match the other server"}>
          <Button type="primary" icon={<ImportOutlined />} disabled={readOnly || selected.length === 0}
            loading={applying} onClick={apply}>
            Apply {selected.length || ""} to this entry
          </Button>
        </Tooltip>,
      ]}
    >
      <Space.Compact style={{ width: "100%", marginBottom: 12 }}>
        <Select
          style={{ width: 240 }}
          value={profileId}
          onChange={setProfileId}
          placeholder="Profile"
          options={profiles.map((p) => ({
            value: p.id,
            label: p.id === activeProfile?.id ? `${p.name} (this connection)` : p.name,
          }))}
        />
        <Input value={dn} onChange={(e) => setDn(e.target.value)} onPressEnter={runCompare}
          placeholder="DN on the other server" style={{ fontFamily: "monospace", fontSize: 12 }} />
        <Button type="primary" onClick={runCompare} loading={loading} disabled={!profile || !dn.trim()}>Compare</Button>
      </Space.Compact>

      {error && <Alert type="error" showIcon message="Could not read entry" description={error} style={{ marginBottom: 12 }} />}
      {remote === null && (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }}
          message={`The entry does not exist on ${profile?.name}`}
          description="Tip: copy the entry (⌘/Ctrl+C), open a window connected to the other server and paste it there." />
      )}

      {remote && (
        <>
          <Space style={{ marginBottom: 8 }} wrap>
            <Tag color="orange">{counts.changed} differ</Tag>
            <Tag color="blue">{counts.onlyLocal} only here</Tag>
            <Tag color="green">{counts.onlyRemote} only there</Tag>
            <Space size={4}><Switch size="small" checked={showEqual} onChange={setShowEqual} /><Text style={{ fontSize: 12 }}>Show equal</Text></Space>
            <Space size={4}><Switch size="small" checked={showOperational} onChange={setShowOperational} /><Text style={{ fontSize: 12 }}>Show operational</Text></Space>
          </Space>
          <Table<AttrDiff>
            size="small"
            rowKey="name"
            dataSource={visible}
            columns={columns}
            pagination={false}
            scroll={{ y: 420 }}
            rowSelection={{
              selectedRowKeys: selected,
              onChange: (keys) => setSelected(keys as string[]),
              getCheckboxProps: (d) => ({ disabled: !isApplicable(d) }),
              renderCell: (_checked, d, _i, node) =>
                isApplicable(d)
                  ? <Tooltip title={`Will ${MODIFY_LABEL[d.status as Exclude<DiffStatus, "equal">]} on this entry`}>{node}</Tooltip>
                  : node,
            }}
            locale={{ emptyText: "No differences" }}
          />
        </>
      )}
    </Modal>
  );
};

export default CompareEntryModal;
