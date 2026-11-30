import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Button, Descriptions, Empty, Input, Modal, Select, Space, Spin, Switch, Table, Tabs, Tag, Tooltip, Typography,
} from "antd";
import { CheckCircleTwoTone, ReloadOutlined, WarningTwoTone } from "@ant-design/icons";
import type { LdapEntry } from "../types";
import * as api from "../api/commands";
import { useAppStore } from "../store/appStore";
import {
  compareCsns, counterRates, formatDuration, monitorMetrics, oidName, type Metric,
} from "../utils/serverStatus";

const { Text } = Typography;

const values = (e: LdapEntry | null | undefined, name: string) =>
  e?.attributes.find((a) => a.name.toLowerCase() === name.toLowerCase())?.values ?? [];

// ─── Overview / root DSE ──────────────────────────────────────────────────────

const OidList: React.FC<{ oids: string[] }> = ({ oids }) => (
  oids.length === 0 ? <Text type="secondary">—</Text> : (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {[...oids].sort((a, b) => (oidName(a) ?? "~" + a).localeCompare(oidName(b) ?? "~" + b)).map((o) => (
        <div key={o} style={{ fontSize: 12 }}>
          {oidName(o) ? <>{oidName(o)} <Text type="secondary" style={{ fontSize: 11 }}>{o}</Text></> : <Text code style={{ fontSize: 11 }}>{o}</Text>}
        </div>
      ))}
    </div>
  )
);

const OverviewTab: React.FC = () => {
  const serverInfo = useAppStore((s) => s.serverInfo);
  const [root, setRoot] = useState<LdapEntry | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getEntry("").then(setRoot).catch((e) => setError(String(e)));
  }, []);

  if (!serverInfo) return null;
  const extra = root?.attributes.filter((a) => !/^(namingContexts|supportedExtension|supportedControl|supportedLDAPVersion|supportedSASLMechanisms|vendorName|vendorVersion|objectClass)$/i.test(a.name)) ?? [];

  return (
    <div style={{ maxHeight: "60vh", overflow: "auto" }}>
      <Descriptions size="small" column={1} bordered labelStyle={{ width: 180 }}>
        <Descriptions.Item label="Vendor">{serverInfo.vendorName ?? "Unknown"} {serverInfo.vendorVersion ?? ""}</Descriptions.Item>
        <Descriptions.Item label="LDAP versions">{serverInfo.supportedLdapVersions.join(", ")}</Descriptions.Item>
        <Descriptions.Item label="SASL mechanisms">
          {serverInfo.supportedSaslMechanisms.length ? serverInfo.supportedSaslMechanisms.map((m) => <Tag key={m}>{m}</Tag>) : "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Naming contexts">
          {serverInfo.namingContexts.map((nc) => <div key={nc}><Text code style={{ fontSize: 11 }}>{nc}</Text></div>)}
        </Descriptions.Item>
        <Descriptions.Item label={`Extensions (${serverInfo.supportedExtensions.length})`}>
          <OidList oids={serverInfo.supportedExtensions} />
        </Descriptions.Item>
        <Descriptions.Item label={`Controls (${serverInfo.supportedControls.length})`}>
          <OidList oids={serverInfo.supportedControls} />
        </Descriptions.Item>
        {extra.map((a) => (
          <Descriptions.Item key={a.name} label={a.name}>
            {a.values.map((v, i) => <div key={i} style={{ fontSize: 12, wordBreak: "break-all" }}>{oidName(v) ? `${oidName(v)} (${v})` : v}</div>)}
          </Descriptions.Item>
        ))}
      </Descriptions>
      {error && <Alert type="warning" style={{ marginTop: 8 }} message={`Could not read root DSE: ${error}`} />}
    </div>
  );
};

// ─── cn=monitor ───────────────────────────────────────────────────────────────

const MonitorTab: React.FC = () => {
  const [base, setBase] = useState("cn=monitor");
  const [entries, setEntries] = useState<LdapEntry[] | null>(null);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [filter, setFilter] = useState("");
  const prev = useRef<{ at: number; metrics: Metric[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.readSubtree(base, 2000);
      const m = monitorMetrics(list);
      const now = Date.now();
      if (prev.current) setRates(counterRates(prev.current.metrics, m, now - prev.current.at));
      prev.current = { at: now, metrics: m };
      setEntries(list); setMetrics(m); setError(null);
    } catch (e) {
      setError(String(e)); setAuto(false);
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => { prev.current = null; setRates({}); void load(); }, [load]);
  useEffect(() => {
    if (!auto) return;
    const t = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(t);
  }, [auto, load]);

  const rows = useMemo(() => {
    const q = filter.toLowerCase();
    return (entries ?? []).flatMap((e) => e.attributes
      .filter((a) => !/^(objectClass|structuralObjectClass|entryDN|subschemaSubentry|hasSubordinates|creatorsName|modifiersName|createTimestamp|modifyTimestamp|entryUUID|entryCSN)$/i.test(a.name))
      .map((a) => ({ key: `${e.dn}|${a.name}`, dn: e.dn, attr: a.name, value: a.values.join(", ") })))
      .filter((r) => !q || r.dn.toLowerCase().includes(q) || r.attr.toLowerCase().includes(q) || r.value.toLowerCase().includes(q));
  }, [entries, filter]);

  return (
    <div>
      <Space style={{ marginBottom: 8 }} wrap>
        <Input size="small" value={base} onChange={(e) => setBase(e.target.value)} style={{ width: 220 }}
          addonBefore="Base" onPressEnter={() => void load()} />
        <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>Refresh</Button>
        <Space size={4}><Switch size="small" checked={auto} onChange={setAuto} /><Text style={{ fontSize: 12 }}>Auto-refresh (5 s)</Text></Space>
      </Space>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 8 }} />}
      {entries && entries.length === 0 && !error && (
        <Alert type="info" showIcon message={`No entries under "${base}"`}
          description="The server may not expose a monitor backend, or the bound user may lack access. Active Directory has no cn=monitor." />
      )}
      {metrics.length > 0 && (
        <Descriptions size="small" bordered column={2} style={{ marginBottom: 8 }}>
          {metrics.map((m) => (
            <Descriptions.Item key={m.key} label={m.label}>
              {m.counter !== undefined ? m.counter.toLocaleString() : m.value}
              {rates[m.key] !== undefined && <Text type="secondary" style={{ fontSize: 11 }}> ({rates[m.key].toFixed(1)}/s)</Text>}
            </Descriptions.Item>
          ))}
        </Descriptions>
      )}
      {entries && entries.length > 0 && (
        <>
          <Input.Search size="small" placeholder="Filter" allowClear value={filter} onChange={(e) => setFilter(e.target.value)} style={{ marginBottom: 6, width: 260 }} />
          <Table size="small" dataSource={rows} pagination={{ pageSize: 50, size: "small" }} scroll={{ y: 300 }}
            columns={[
              { title: "Entry", dataIndex: "dn", width: "40%", render: (v: string) => <Text style={{ fontSize: 11 }}>{v}</Text> },
              { title: "Attribute", dataIndex: "attr", width: "20%" },
              { title: "Value", dataIndex: "value", render: (v: string) => <Text style={{ fontSize: 12, wordBreak: "break-all" }}>{v}</Text> },
            ]} />
        </>
      )}
    </div>
  );
};

// ─── Replication (contextCSN) ─────────────────────────────────────────────────

interface ServerCsns { label: string; values: string[]; error?: string }

const ReplicationTab: React.FC = () => {
  const { serverInfo, activeProfile, profiles } = useAppStore();
  const [base, setBase] = useState(serverInfo?.activeBaseDn ?? "");
  const [others, setOthers] = useState<string[]>([]);
  const [data, setData] = useState<ServerCsns[] | null>(null);
  const [loading, setLoading] = useState(false);

  const candidates = profiles.filter((p) => p.id !== activeProfile?.id);

  const load = async () => {
    setLoading(true);
    const activeLabel = activeProfile?.name ?? "Current";
    const tasks: Promise<ServerCsns>[] = [
      api.getEntry(base)
        .then((e) => ({ label: activeLabel, values: values(e, "contextCSN") }))
        .catch((e) => ({ label: activeLabel, values: [], error: String(e) })),
      ...others.map((id) => {
        const p = profiles.find((x) => x.id === id)!;
        return api.fetchRemoteEntry(p, base)
          .then((e) => e ? { label: p.name, values: values(e, "contextCSN") } : { label: p.name, values: [], error: "Base DN not found" })
          .catch((e) => ({ label: p.name, values: [], error: String(e) }));
      }),
    ];
    setData(await Promise.all(tasks));
    setLoading(false);
  };

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => data ? compareCsns(data) : [], [data]);
  const servers = data?.map((d) => d.label) ?? [];
  const inSync = rows.length > 0 && data!.length > 1 &&
    rows.every((r) => servers.every((s) => r.byServer[s]?.time === r.newest));

  return (
    <div>
      <Space style={{ marginBottom: 8 }} wrap>
        <Select size="small" value={base} onChange={setBase} style={{ width: 240 }}
          options={(serverInfo?.namingContexts ?? []).map((nc) => ({ value: nc, label: nc }))} />
        <Select size="small" mode="multiple" placeholder="Compare with profiles…" value={others} onChange={setOthers}
          style={{ minWidth: 260 }} options={candidates.map((p) => ({ value: p.id, label: `${p.name} (${p.host})` }))} />
        <Button size="small" type="primary" icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>Check</Button>
      </Space>
      <div style={{ fontSize: 12, marginBottom: 8 }}>
        <Text type="secondary">
          Compares <Text code>contextCSN</Text> (OpenLDAP syncrepl) on the naming context. Each server ID (SID) is a
          provider; a server lagging behind the newest CSN for a SID hasn&apos;t received all of that provider&apos;s changes.
        </Text>
      </div>
      {loading && !data && <Spin />}
      {data?.filter((d) => d.error).map((d) => (
        <Alert key={d.label} type="error" showIcon style={{ marginBottom: 6 }} message={`${d.label}: ${d.error}`} />
      ))}
      {data && rows.length === 0 && !loading && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No contextCSN found — the server may not use syncrepl, or uses another mechanism (e.g. 389-DS RUV, AD USNs)." />
      )}
      {rows.length > 0 && (
        <>
          {data!.length > 1 && (
            <Alert style={{ marginBottom: 8 }} showIcon type={inSync ? "success" : "warning"}
              message={inSync ? "All servers are in sync" : "Servers are not in sync"} />
          )}
          <Table size="small" pagination={false} rowKey="sid" dataSource={rows}
            columns={[
              { title: "SID", dataIndex: "sid", width: 70 },
              ...servers.map((s) => ({
                title: s,
                key: s,
                render: (_: unknown, r: typeof rows[number]) => {
                  const c = r.byServer[s];
                  if (!c) return <Text type="secondary">missing</Text>;
                  const lag = r.newest - c.time;
                  return (
                    <Tooltip title={c.raw}>
                      <Space size={4}>
                        {lag === 0 ? <CheckCircleTwoTone twoToneColor="#52c41a" /> : <WarningTwoTone twoToneColor="#faad14" />}
                        <span style={{ fontSize: 12 }}>{new Date(c.time).toLocaleString()}</span>
                        {lag > 0 && <Tag color="orange">−{formatDuration(lag)}</Tag>}
                      </Space>
                    </Tooltip>
                  );
                },
              })),
            ]} />
        </>
      )}
    </div>
  );
};

// ─── Modal ────────────────────────────────────────────────────────────────────

const ServerStatusModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const activeProfile = useAppStore((s) => s.activeProfile);
  return (
    <Modal open={open} onCancel={onClose} footer={null} width={860} destroyOnHidden
      title={`Server status${activeProfile ? ` — ${activeProfile.name}` : ""}`}>
      <Tabs items={[
        { key: "overview", label: "Overview", children: <OverviewTab /> },
        { key: "monitor", label: "Monitor", children: <MonitorTab /> },
        { key: "replication", label: "Replication", children: <ReplicationTab /> },
      ]} />
    </Modal>
  );
};

export default ServerStatusModal;
