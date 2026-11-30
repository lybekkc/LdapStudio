import React, { useState, useEffect } from "react";
import {
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Tabs,
  Table,
  Popconfirm,
  Alert,
  Space,
  Typography,
  Switch,
  Tooltip,
  Collapse,
} from "antd";
import { PlusOutlined, DeleteOutlined, ApiOutlined, LockOutlined, EditOutlined, FolderOpenOutlined } from "@ant-design/icons";
import { open as dialogOpen } from "@tauri-apps/plugin-dialog";
import * as api from "../api/commands";
import { v4 as uuidv4 } from "uuid";
import { useAppStore } from "../store/appStore";
import type { AuthMethod, ConnectionProfile, ConnectionType } from "../types";
import { useT } from "../i18n/useT";

const { Text } = Typography;

interface FormValues {
  name: string;
  host: string;
  port: number;
  connectionType: ConnectionType;
  authKind: AuthMethod["kind"];
  bindDn?: string;
  password?: string;
  caCertPath?: string;
  clientCertPath?: string;
  clientKeyPath?: string;
  skipVerify?: boolean;
  sshEnabled?: boolean;
  sshHost?: string;
  sshPort?: number;
  sshUser?: string;
  sshKey?: string;
  baseDn?: string;
  timeoutSecs: number;
  readOnly: boolean;
  enterpriseBaseOid?: string;
}

function formToProfile(values: FormValues, id?: string): ConnectionProfile {
  let auth: AuthMethod;
  switch (values.authKind) {
    case "SIMPLE_BIND":
      auth = { kind: "SIMPLE_BIND", bind_dn: values.bindDn ?? "", password: values.password ?? "" };
      break;
    case "SASL_EXTERNAL":
    case "SASL_GSSAPI":
      auth = { kind: values.authKind };
      break;
    default:
      auth = { kind: "ANONYMOUS" };
  }

  return {
    id: id ?? uuidv4(),
    name: values.name,
    host: values.host,
    port: values.port,
    connectionType: values.connectionType,
    auth,
    baseDn: values.baseDn?.trim() || null,
    timeoutSecs: values.timeoutSecs,
    readOnly: values.readOnly,
    enterpriseBaseOid: values.enterpriseBaseOid?.trim() || undefined,
    tls: {
      caCertPath: values.caCertPath?.trim() || null,
      clientCertPath: values.clientCertPath?.trim() || null,
      clientKeyPath: values.clientKeyPath?.trim() || null,
      skipVerify: !!values.skipVerify,
    },
    sshTunnel: values.sshEnabled && values.sshHost?.trim()
      ? { host: values.sshHost.trim(), port: values.sshPort || 22, user: values.sshUser?.trim() ?? "", identityFile: values.sshKey?.trim() || null }
      : null,
  };
}

function profileToForm(p: ConnectionProfile): FormValues {
  const base: Omit<FormValues, "authKind" | "bindDn" | "password"> = {
    name: p.name,
    host: p.host,
    port: p.port,
    connectionType: p.connectionType,
    baseDn: p.baseDn ?? "",
    timeoutSecs: p.timeoutSecs,
    readOnly: p.readOnly ?? false,
    enterpriseBaseOid: p.enterpriseBaseOid ?? "",
    caCertPath: p.tls?.caCertPath ?? "",
    clientCertPath: p.tls?.clientCertPath ?? "",
    clientKeyPath: p.tls?.clientKeyPath ?? "",
    skipVerify: p.tls?.skipVerify ?? false,
    sshEnabled: !!p.sshTunnel?.host,
    sshHost: p.sshTunnel?.host ?? "",
    sshPort: p.sshTunnel?.port ?? 22,
    sshUser: p.sshTunnel?.user ?? "",
    sshKey: p.sshTunnel?.identityFile ?? "",
  };
  if (p.auth.kind === "SIMPLE_BIND") {
    return { ...base, authKind: "SIMPLE_BIND", bindDn: p.auth.bind_dn, password: p.auth.password };
  }
  return { ...base, authKind: p.auth.kind };
}

// ─── Connection Form (new / edit) ────────────────────────────────────────────

export interface ConnectionFormProps {
  initialValues?: ConnectionProfile;
  onSave: (p: ConnectionProfile) => void;
  onConnect: (p: ConnectionProfile) => void;
  loading: boolean;
}

export const ConnectionForm: React.FC<ConnectionFormProps> = ({ initialValues, onSave, onConnect, loading }) => {
  const t = useT();
  const [form] = Form.useForm<FormValues>();
  const authKind = Form.useWatch("authKind", form);
  const connectionType = Form.useWatch("connectionType", form);

  const defaultPort = connectionType === "LDAPS" ? 636 : 389;
  const hasStoredPassword = initialValues?.auth.kind === "SIMPLE_BIND";
  const [gssapiSupported, setGssapiSupported] = useState(false);
  useEffect(() => {
    api.platformCapabilities().then((c) => setGssapiSupported(c.gssapi)).catch(() => {});
  }, []);
  const isTls = connectionType === "LDAPS" || connectionType === "START_TLS";
  const sshEnabled = Form.useWatch("sshEnabled", form);

  const pickKey = async () => {
    const path = await dialogOpen({ multiple: false });
    if (typeof path === "string") form.setFieldValue("sshKey", path);
  };

  const pickPem = async (field: "caCertPath" | "clientCertPath" | "clientKeyPath") => {
    const path = await dialogOpen({ multiple: false, filters: [{ name: "PEM", extensions: ["pem", "crt", "cer", "key"] }] });
    if (typeof path === "string") form.setFieldValue(field, path);
  };

  const handleConnect = async () => {
    const values = await form.validateFields();
    const profile = formToProfile(values, initialValues?.id);
    onConnect(profile);
  };

  const handleSave = async () => {
    const values = await form.validateFields();
    const profile = formToProfile(values, initialValues?.id);
    onSave(profile);
  };

  const initVals = initialValues
    ? profileToForm(initialValues)
    : {
        name: t("conn.defaultName"),
        host: "",
        port: 636,
        connectionType: "LDAPS" as ConnectionType,
        authKind: "SIMPLE_BIND" as const,
        timeoutSecs: 15,
        readOnly: false,
      };

  return (
    <Form form={form} layout="vertical" initialValues={initVals} style={{ maxWidth: 520 }}>
      <Form.Item name="name" label={t("conn.profileName")} rules={[{ required: true }]}>
        <Input placeholder="My LDAP Server" />
      </Form.Item>

      <Form.Item label={t("conn.server")} style={{ marginBottom: 0 }}>
        <Space.Compact style={{ width: "100%" }}>
          <Form.Item name="host" noStyle rules={[{ required: true, message: t("conn.hostRequired") }]}>
            <Input style={{ width: "70%" }} placeholder="ldap.example.com" />
          </Form.Item>
          <Form.Item name="port" noStyle>
            <InputNumber style={{ width: "30%" }} min={1} max={65535} placeholder={String(defaultPort)} />
          </Form.Item>
        </Space.Compact>
      </Form.Item>

      <Form.Item name="connectionType" label={t("conn.type")}>
        <Select
          options={[
            { value: "PLAIN",     label: t("conn.typePlain") },
            { value: "LDAPS",     label: t("conn.typeLdaps") },
            { value: "START_TLS", label: t("conn.typeStartTls") },
          ]}
        />
      </Form.Item>

      <Form.Item name="authKind" label={t("conn.auth")}>
        <Select
          options={[
            { value: "ANONYMOUS",   label: t("conn.authAnonymous") },
            { value: "SIMPLE_BIND", label: t("conn.authSimple") },
            { value: "SASL_EXTERNAL", label: t("conn.authExternal") },
            ...(gssapiSupported ? [{ value: "SASL_GSSAPI", label: t("conn.authGssapi") }] : []),
          ]}
        />
      </Form.Item>

      {(authKind === "SIMPLE_BIND") && (
        <Form.Item name="bindDn" label="Bind DN" rules={[{ required: true }]}>
          <Input placeholder="cn=Directory Manager,dc=example,dc=com" />
        </Form.Item>
      )}

      {authKind === "SASL_GSSAPI" && (
        <Alert
          type="info" showIcon style={{ marginBottom: 16 }}
          message={t("conn.gssapiInfo")}
        />
      )}

      {authKind === "SIMPLE_BIND" && (
        <Form.Item
          name="password"
          label={t("conn.password")}
          rules={[{ required: !hasStoredPassword }]}
          extra={hasStoredPassword ? t("conn.passwordStored") : undefined}
        >
          <Input.Password placeholder={hasStoredPassword ? "••••••••" : undefined} />
        </Form.Item>
      )}

      <Form.Item name="baseDn" label={<span>Base DN <Text type="secondary">{t("conn.baseDnHint")}</Text></span>}>
        <Input placeholder="dc=example,dc=com" />
      </Form.Item>

      <Form.Item
        name="enterpriseBaseOid"
        label={
          <span>
            {t("conn.oid")}{" "}
            <Text type="secondary">{t("conn.oidHint")}</Text>
          </span>
        }
        validateTrigger="onBlur"
        extra={
          <div style={{ fontSize: 11, color: "#888", lineHeight: 1.6 }}>
            <div style={{ marginBottom: 4 }}>
              {t("conn.oidHelp")}
            </div>
            <div style={{ marginBottom: 4 }}>
              <Text strong style={{ fontSize: 11 }}>{t("conn.oidExample")}</Text>
              <div style={{ fontFamily: "monospace", fontSize: 11, marginTop: 2, color: "#555" }}>
                <Text code style={{ fontSize: 10 }}>1.3.6.1.4.1</Text>
                <Text type="secondary" style={{ fontSize: 10 }}>{t("conn.oidArc")}</Text>
                <br />
                <Text code style={{ fontSize: 10 }}>1.3.6.1.4.1.<strong>53391</strong></Text>
                <Text type="secondary" style={{ fontSize: 10 }}>{t("conn.oidPen")}</Text>
                <br />
                <Text code style={{ fontSize: 10 }}>1.3.6.1.4.1.53391<strong>.1.2</strong></Text>
                <Text type="secondary" style={{ fontSize: 10 }}>{t("conn.oidSubArc")}</Text>
              </div>
            </div>
            <div>
              {t("conn.oidTip")}{" "}
              <a href="https://www.iana.org/assignments/enterprise-numbers/" target="_blank" rel="noopener noreferrer">
                IANA Enterprise Numbers ↗
              </a>
            </div>
          </div>
        }
        rules={[{
          pattern: /^[0-9]+(\.[0-9]+)*$/,
          message: t("conn.oidInvalid"),
        }]}
      >
        <Input
          placeholder="1.3.6.1.4.1.53391"
          style={{ fontFamily: "monospace" }}
        />
      </Form.Item>

      {isTls && (
        <Collapse
          size="small"
          style={{ marginBottom: 16 }}
          defaultActiveKey={authKind === "SASL_EXTERNAL" ? ["tls"] : []}
          items={[{
            key: "tls",
            label: t("conn.tlsOptions"),
            forceRender: true,
            children: (
              <>
                {(["caCertPath", "clientCertPath", "clientKeyPath"] as const).map((field) => (
                  <Form.Item
                    key={field}
                    label={t(({ caCertPath: "conn.caCert", clientCertPath: "conn.clientCert", clientKeyPath: "conn.clientKey" } as const)[field])}
                    rules={field !== "caCertPath" && authKind === "SASL_EXTERNAL" ? [{ required: true }] : []}
                    name={field}
                  >
                    <Input
                      placeholder={t("conn.pemPlaceholder")}
                      addonAfter={<FolderOpenOutlined onClick={() => pickPem(field)} style={{ cursor: "pointer" }} />}
                    />
                  </Form.Item>
                ))}
                <Form.Item
                  name="skipVerify"
                  valuePropName="checked"
                  label={t("conn.skipVerify")}
                  extra={<Text type="danger" style={{ fontSize: 11 }}>{t("conn.skipVerifyWarn")}</Text>}
                >
                  <Switch />
                </Form.Item>
              </>
            ),
          }]}
        />
      )}

      <Collapse
        size="small"
        style={{ marginBottom: 16 }}
        defaultActiveKey={initialValues?.sshTunnel?.host ? ["ssh"] : []}
        items={[{
          key: "ssh",
          label: t("conn.sshTunnel"),
          forceRender: true,
          children: (
            <>
              <Form.Item name="sshEnabled" valuePropName="checked" label={t("conn.sshEnable")}
                extra={<Text type="secondary" style={{ fontSize: 11 }}>
                  {t("conn.sshHelp")}
                </Text>}>
                <Switch />
              </Form.Item>
              {sshEnabled && (
                <>
                  <Space.Compact style={{ width: "100%" }}>
                    <Form.Item name="sshHost" label={t("conn.sshHost")} style={{ flex: 1 }} rules={[{ required: true, message: t("conn.sshHostRequired") }]}>
                      <Input placeholder={t("conn.sshHostPlaceholder")} />
                    </Form.Item>
                    <Form.Item name="sshPort" label={t("conn.port")} style={{ width: 100 }}>
                      <InputNumber min={1} max={65535} placeholder="22" style={{ width: "100%" }} />
                    </Form.Item>
                  </Space.Compact>
                  <Form.Item name="sshUser" label={t("conn.sshUser")}>
                    <Input placeholder={t("conn.sshUserPlaceholder")} />
                  </Form.Item>
                  <Form.Item name="sshKey" label={t("conn.sshKey")}>
                    <Input placeholder="~/.ssh/id_ed25519"
                      addonAfter={<FolderOpenOutlined onClick={pickKey} style={{ cursor: "pointer" }} />} />
                  </Form.Item>
                </>
              )}
            </>
          ),
        }]}
      />

      <Form.Item name="timeoutSecs" label={t("conn.timeout")}>
        <InputNumber min={3} max={120} />
      </Form.Item>

      <Form.Item
        name="readOnly"
        valuePropName="checked"
        label={
          <span>
            <LockOutlined style={{ marginRight: 6, color: "#722ed1" }} />
            {t("conn.readOnly")}
          </span>
        }
        extra={
          <Text type="secondary" style={{ fontSize: 11 }}>
            {t("conn.readOnlyHelp")}
          </Text>
        }
      >
        <Switch />
      </Form.Item>

      <Form.Item>
        <Space>
          <Button type="primary" icon={<ApiOutlined />} loading={loading} onClick={handleConnect}>
            {t("common.connect")}
          </Button>
          <Button onClick={handleSave}>{t("conn.saveProfile")}</Button>
        </Space>
      </Form.Item>
    </Form>
  );
};

// ─── Main Connection Dialog ──────────────────────────────────────────────────

const ConnectionDialog: React.FC = () => {
  const {
    showConnectionDialog,
    profiles,
    connecting,
    connectionError,
    connected,
    connectToServer,
    saveProfile,
    removeProfile,
    setShowConnectionDialog,
  } = useAppStore();

  const t = useT();
  const [editingProfile, setEditingProfile] = useState<ConnectionProfile | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<string>("new");
  const [tabInitialized, setTabInitialized] = useState(false);

  // Switch to profiles tab once profiles are loaded (async from storage)
  useEffect(() => {
    if (!showConnectionDialog) {
      setTabInitialized(false);
      return;
    }
    if (!tabInitialized && profiles.length > 0) {
      setActiveTab("profiles");
      setTabInitialized(true);
    }
  }, [showConnectionDialog, profiles.length, tabInitialized]);

  const profileColumns = [
    {
      title: t("conn.colName"),
      dataIndex: "name",
      key: "name",
      render: (text: string, record: ConnectionProfile) => (
        <span>
          {record.readOnly && (
            <Tooltip title={t("conn.readOnlyProfile")}>
              <LockOutlined style={{ color: "#722ed1", marginRight: 6, fontSize: 11 }} />
            </Tooltip>
          )}
          <Text strong style={{ fontSize: 13 }}>{text}</Text>
        </span>
      ),
    },
    {
      title: t("conn.colHost"),
      render: (_: unknown, r: ConnectionProfile) => (
        <Text type="secondary" style={{ fontSize: 12 }}>{r.host}:{r.port}</Text>
      ),
    },
    {
      title: t("conn.colType"),
      dataIndex: "connectionType",
      key: "connectionType",
      render: (t: string) => <Text type="secondary" style={{ fontSize: 12 }}>{t}</Text>,
    },
    {
      title: "",
      key: "actions",
      width: 150,
      render: (_: unknown, record: ConnectionProfile) => (
        <Space>
          <Tooltip title={t("common.connect")}>
            <Button
              type="primary"
              size="small"
              icon={<ApiOutlined />}
              onClick={() => connectToServer(record)}
              loading={connecting}
            >
              {t("common.connect")}
            </Button>
          </Tooltip>
          <Tooltip title={t("conn.editProfile")}>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => setEditingProfile(record)}
            />
          </Tooltip>
          <Tooltip title={t("conn.deleteProfile")}>
            <Popconfirm
              title={t("conn.deleteConfirm")}
              okText={t("common.delete")}
              okType="danger"
              cancelText={t("common.cancel")}
              onConfirm={() => removeProfile(record.id)}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </Tooltip>
        </Space>
      ),
    },
  ];

  const tabItems = [
    {
      key: "new",
      label: (
        <span>
          <PlusOutlined /> {t("conn.newConnection")}
        </span>
      ),
      children: (
        <ConnectionForm
          onSave={async (p) => { await saveProfile(p); }}
          onConnect={connectToServer}
          loading={connecting}
        />
      ),
    },
    {
      key: "profiles",
      label: t("conn.savedProfiles", { count: profiles.length }),
      children: editingProfile ? (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
            <Button size="small" icon={<EditOutlined />} onClick={() => setEditingProfile(undefined)}>
              {t("conn.backToList")}
            </Button>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t("conn.editing")} <strong>{editingProfile.name}</strong>
            </Text>
          </div>
          <ConnectionForm
            initialValues={editingProfile}
            onSave={async (p) => { await saveProfile(p); setEditingProfile(undefined); }}
            onConnect={connectToServer}
            loading={connecting}
          />
        </div>
      ) : (
        <Table
          dataSource={profiles}
          columns={profileColumns}
          rowKey="id"
          pagination={false}
          size="small"
        />
      ),
    },
  ];

  return (
    <Modal
      open={showConnectionDialog}
      title={t("conn.title")}
      footer={null}
      width={640}
      onCancel={() => { if (connected) setShowConnectionDialog(false); }}
      closable={connected}
      maskClosable={false}
    >
      {connectionError && (
        <Alert
          type="error"
          message={t("conn.failed")}
          description={connectionError}
          showIcon
          closable
          style={{ marginBottom: 16 }}
        />
      )}
      <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />
    </Modal>
  );
};

export default ConnectionDialog;
