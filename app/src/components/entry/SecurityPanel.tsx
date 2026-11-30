import React from "react";
import { App as AntApp, Button, Collapse, Descriptions, Empty, Space, Tag, Tooltip, Typography } from "antd";
import {
  LockOutlined, UnlockOutlined, StopOutlined, CheckCircleOutlined, WarningOutlined, SafetyOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import type { LdapEntry, LdapMod } from "../../types";
import {
  analyzeAccount, lifecycleFacts, memberships, accessControl, parseAci, parseOlcAccess,
  type Fact, type AccountAction,
} from "../../utils/entrySecurity";

dayjs.extend(relativeTime);
const { Text } = Typography;

interface Props {
  entry: LdapEntry;
  readOnly: boolean;
  dateFormat: string;
  onNavigate: (dn: string) => void;
  onModify: (mods: LdapMod[]) => Promise<void>;
}

const KIND_LABEL = { openldap: "OpenLDAP ppolicy", "389ds": "389-DS / RHDS", ad: "Active Directory" } as const;
const TONE_COLOR = { ok: "#52c41a", warn: "#fa8c16", danger: "#ff4d4f" } as const;

const FactValue: React.FC<{ f: Fact; dateFormat: string; onNavigate: (dn: string) => void }> = ({ f, dateFormat, onNavigate }) => {
  const color = f.tone ? TONE_COLOR[f.tone] : undefined;
  if (f.isDn) return <Text code style={{ fontSize: 11, cursor: "pointer" }} onClick={() => onNavigate(f.value)}>{f.value}</Text>;
  return (
    <Tooltip title={<span>{f.attr}: {f.value}</span>}>
      <span style={{ color, fontSize: 12 }}>
        {f.date ? `${dayjs(f.date).format(dateFormat)} (${dayjs(f.date).fromNow()})` : f.value}
        {f.date && f.label === "Failed logins" && <Text type="secondary" style={{ fontSize: 11 }}> — {f.value}×, last</Text>}
      </span>
    </Tooltip>
  );
};

const SecurityPanel: React.FC<Props> = ({ entry, readOnly, dateFormat, onNavigate, onModify }) => {
  const { modal, message } = AntApp.useApp();
  const account = analyzeAccount(entry);
  const lifecycle = lifecycleFacts(entry);
  const groups = memberships(entry);
  const acl = accessControl(entry);

  const runAction = (a: AccountAction) => {
    modal.confirm({
      title: a.label,
      content: (
        <div>
          <Text>{a.description}</Text>
          <pre style={{ fontSize: 11, marginTop: 8, background: "rgba(127,127,127,0.08)", padding: 6 }}>
            {a.mods.map((m) => `${m.op.toLowerCase()}: ${m.attr}${m.values.length ? " = " + m.values.join(", ") : ""}`).join("\n")}
          </pre>
        </div>
      ),
      okButtonProps: { danger: a.danger },
      onOk: async () => {
        try {
          await onModify(a.mods);
          message.success(`${a.label}: done`);
        } catch (e) {
          message.error(`${a.label} failed: ${e}`);
        }
      },
    });
  };

  const statusTags = account && (
    <Space size={4} wrap>
      {account.disabled && <Tag icon={<StopOutlined />} color="red">Disabled</Tag>}
      {account.locked && <Tag icon={<LockOutlined />} color="red">{account.lockInfo ?? "Locked"}</Tag>}
      {account.mustChangePassword && <Tag icon={<WarningOutlined />} color="orange">Must change password</Tag>}
      {!account.disabled && !account.locked && !account.mustChangePassword && <Tag icon={<CheckCircleOutlined />} color="green">Active</Tag>}
      <Tag>{KIND_LABEL[account.kind]}</Tag>
    </Space>
  );

  const items = [
    account && {
      key: "account",
      label: <Space><SafetyOutlined />Account & password policy</Space>,
      children: (
        <Space direction="vertical" style={{ width: "100%" }} size={8}>
          {statusTags}
          <Descriptions size="small" column={1} bordered>
            {account.facts.map((f) => (
              <Descriptions.Item key={f.attr} label={<span style={{ fontSize: 12 }}>{f.label}</span>}>
                <FactValue f={f} dateFormat={dateFormat} onNavigate={onNavigate} />
              </Descriptions.Item>
            ))}
          </Descriptions>
          <Space wrap>
            {account.actions.map((a) => (
              <Tooltip key={a.id} title={readOnly ? "Profile is read-only" : a.description}>
                <Button
                  size="small"
                  danger={a.danger}
                  icon={a.id === "unlock" || a.id === "enable" ? <UnlockOutlined /> : a.id === "lock" || a.id === "disable" ? <LockOutlined /> : undefined}
                  disabled={readOnly}
                  onClick={() => runAction(a)}
                >
                  {a.label}
                </Button>
              </Tooltip>
            ))}
          </Space>
        </Space>
      ),
    },
    groups.length > 0 && {
      key: "groups",
      label: `Group memberships (${groups.length})`,
      children: (
        <Space direction="vertical" size={2}>
          {groups.map((g) => (
            <Text key={g} code style={{ fontSize: 11, cursor: "pointer" }} onClick={() => onNavigate(g)}>{g}</Text>
          ))}
        </Space>
      ),
    },
    (acl.aci.length > 0 || acl.olcAccess.length > 0 || acl.hasNtSecurityDescriptor) && {
      key: "acl",
      label: `Access control (${acl.aci.length + acl.olcAccess.length + (acl.hasNtSecurityDescriptor ? 1 : 0)})`,
      children: (
        <Space direction="vertical" style={{ width: "100%" }} size={8}>
          {acl.hasNtSecurityDescriptor && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              nTSecurityDescriptor is present (binary Windows security descriptor — not decoded).
            </Text>
          )}
          {acl.aci.map((raw, i) => {
            const a = parseAci(raw);
            if (!a) return <Text key={i} code style={{ fontSize: 11 }}>{raw}</Text>;
            return (
              <div key={i} style={{ border: "1px solid rgba(127,127,127,0.2)", borderRadius: 4, padding: 6 }}>
                <Text strong style={{ fontSize: 12 }}>{a.name}</Text>
                {a.targets.map((t) => <div key={t}><Text type="secondary" style={{ fontSize: 11 }}>{t}</Text></div>)}
                {a.rules.map((r, j) => (
                  <div key={j} style={{ fontSize: 11 }}>
                    <Tag color={r.allow ? "green" : "red"} style={{ fontSize: 10 }}>{r.allow ? "allow" : "deny"}</Tag>
                    {r.rights.map((x) => <Tag key={x} style={{ fontSize: 10 }}>{x}</Tag>)}
                    <Text code style={{ fontSize: 11 }}>{r.subject}</Text>
                  </div>
                ))}
              </div>
            );
          })}
          {acl.olcAccess.map((raw, i) => {
            const p = parseOlcAccess(raw);
            if (!p) return <Text key={i} code style={{ fontSize: 11 }}>{raw}</Text>;
            return (
              <div key={i} style={{ border: "1px solid rgba(127,127,127,0.2)", borderRadius: 4, padding: 6 }}>
                <Text style={{ fontSize: 12 }}>
                  {p.index !== null && <Tag style={{ fontSize: 10 }}>{p.index}</Tag>}
                  to <Text code style={{ fontSize: 11 }}>{p.what}</Text>
                </Text>
                {p.by.map((b, j) => (
                  <div key={j} style={{ fontSize: 11, marginLeft: 16 }}>
                    by <Text code style={{ fontSize: 11 }}>{b.who}</Text>{" "}
                    <Tag color={/none/i.test(b.access) ? "red" : /write|manage/i.test(b.access) ? "orange" : "blue"} style={{ fontSize: 10 }}>
                      {b.access || "?"}
                    </Tag>
                  </div>
                ))}
              </div>
            );
          })}
        </Space>
      ),
    },
    lifecycle.length > 0 && {
      key: "lifecycle",
      label: "Entry metadata",
      children: (
        <Descriptions size="small" column={1} bordered>
          {lifecycle.map((f) => (
            <Descriptions.Item key={f.attr} label={<span style={{ fontSize: 12 }}>{f.label}</span>}>
              <FactValue f={f} dateFormat={dateFormat} onNavigate={onNavigate} />
            </Descriptions.Item>
          ))}
        </Descriptions>
      ),
    },
  ].filter(Boolean) as { key: string; label: React.ReactNode; children: React.ReactNode }[];

  if (items.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="No account status, access control or operational metadata found for this entry"
        style={{ marginTop: 40 }}
      />
    );
  }

  return (
    <div style={{ padding: 12 }}>
      <Collapse size="small" defaultActiveKey={items.map((i) => i.key)} items={items} />
    </div>
  );
};

export default SecurityPanel;
