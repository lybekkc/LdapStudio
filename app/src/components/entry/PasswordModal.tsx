import React, { useEffect, useMemo, useState } from "react";
import {
  Alert, App as AntApp, Button, Checkbox, Form, Input, Modal, Progress, Radio, Select, Space, Tooltip, Typography,
} from "antd";
import { CopyOutlined, KeyOutlined, ThunderboltOutlined } from "@ant-design/icons";
import type { LdapEntry } from "../../types";
import * as api from "../../api/commands";
import { useAppStore } from "../../store/appStore";
import {
  generatePassword, passwordEntropy, hashLdapPassword, HASH_SCHEME_OPTIONS, type HashScheme,
} from "../../utils/ldapPassword";

const { Text } = Typography;

export const PASSWORD_MODIFY_OID = "1.3.6.1.4.1.4203.1.11.1";

const PASSWORD_OCS = new Set([
  "person", "organizationalperson", "inetorgperson", "posixaccount", "shadowaccount",
  "simplesecurityobject", "account", "user",
]);

/** Whether it makes sense to offer "Set password" for this entry. */
export const canHavePassword = (e: LdapEntry) =>
  (e.attributes.find((a) => a.name.toLowerCase() === "objectclass")?.values ?? [])
    .some((o) => PASSWORD_OCS.has(o.toLowerCase()));

const isActiveDirectory = (e: LdapEntry) =>
  e.attributes.some((a) => a.name.toLowerCase() === "samaccountname");

interface Props {
  entry: LdapEntry;
  open: boolean;
  onClose: () => void;
}

type Mode = "exop" | "attribute";

const PasswordModal: React.FC<Props> = ({ entry, open, onClose }) => {
  const { message } = AntApp.useApp();
  const { serverInfo, activeProfile, modifyEntry, addModLog } = useAppStore();
  const exopSupported = !!serverInfo?.supportedExtensions?.includes(PASSWORD_MODIFY_OID);
  const boundDn = activeProfile?.auth.kind === "SIMPLE_BIND" ? activeProfile.auth.bind_dn : "";
  const isSelf = !!boundDn && boundDn.toLowerCase() === entry.dn.toLowerCase();

  const [mode, setMode] = useState<Mode>(exopSupported ? "exop" : "attribute");
  const [serverGenerates, setServerGenerates] = useState(false);
  const [oldPw, setOldPw] = useState("");
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [scheme, setScheme] = useState<HashScheme>("SSHA512");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(exopSupported ? "exop" : "attribute");
    setServerGenerates(false);
    setOldPw(""); setPw(""); setConfirm(""); setResult(null);
  }, [open, exopSupported]);

  const entropy = useMemo(() => passwordEntropy(pw), [pw]);
  const strength = entropy >= 100 ? { pct: 100, color: "#52c41a", label: "Strong" }
    : entropy >= 60 ? { pct: 66, color: "#faad14", label: "Fair" }
    : { pct: Math.max(10, entropy / 0.6), color: "#ff4d4f", label: "Weak" };

  const needsPw = !(mode === "exop" && serverGenerates);
  const mismatch = needsPw && confirm !== "" && pw !== confirm;
  const canSubmit = !busy && (!needsPw || (pw !== "" && pw === confirm)) && (!isSelf || mode !== "exop" || oldPw !== "");

  const log = (success: boolean, details: string, error?: string) => addModLog({
    id: crypto.randomUUID(), timestamp: new Date().toISOString(),
    operation: "password", dn: entry.dn, details, success, error,
  });

  const submit = async () => {
    setBusy(true);
    try {
      if (mode === "exop") {
        const gen = await api.passwordModify(entry.dn, isSelf ? oldPw : null, serverGenerates ? null : pw);
        log(true, "Password Modify extended operation");
        if (gen) { setResult(gen); message.success("Password changed — server generated a new password"); return; }
      } else {
        const hashed = await hashLdapPassword(pw, scheme);
        await modifyEntry(entry.dn, [{ op: "REPLACE", attr: "userPassword", values: [hashed] }]);
      }
      message.success("Password changed");
      onClose();
    } catch (e) {
      if (mode === "exop") log(false, "Password Modify extended operation", String(e));
      message.error(`Password change failed: ${e}`);
    } finally {
      setBusy(false);
    }
  };

  const fillGenerated = () => { const g = generatePassword(20); setPw(g); setConfirm(g); };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={<span><KeyOutlined /> Set password</span>}
      okText={result ? "Close" : "Set password"}
      onOk={result ? onClose : submit}
      okButtonProps={{ disabled: !result && !canSubmit, loading: busy }}
      cancelButtonProps={{ style: result ? { display: "none" } : undefined }}
      destroyOnHidden
    >
      <Text code style={{ fontSize: 11, wordBreak: "break-all" }}>{entry.dn}</Text>

      {result ? (
        <Alert
          style={{ marginTop: 12 }}
          type="success"
          message="Server-generated password"
          description={
            <Space.Compact style={{ width: "100%" }}>
              <Input readOnly value={result} style={{ fontFamily: "monospace" }} />
              <Button icon={<CopyOutlined />} onClick={() => navigator.clipboard.writeText(result)} />
            </Space.Compact>
          }
        />
      ) : (
        <Form layout="vertical" size="small" style={{ marginTop: 12 }}>
          {isActiveDirectory(entry) && (
            <Alert type="warning" showIcon style={{ marginBottom: 12 }}
              message="Active Directory passwords (unicodePwd) can't be set from here; use the AD tools." />
          )}
          <Form.Item label="Method">
            <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)}>
              <Space direction="vertical">
                <Tooltip title={exopSupported ? undefined : "The server doesn't advertise the Password Modify extension"}>
                  <Radio value="exop" disabled={!exopSupported}>
                    Server-side (Password Modify, RFC 3062) — server applies its own hashing and policy
                  </Radio>
                </Tooltip>
                <Radio value="attribute">Write <Text code>userPassword</Text> hashed in the client</Radio>
              </Space>
            </Radio.Group>
          </Form.Item>

          {mode === "exop" && (
            <Form.Item>
              <Checkbox checked={serverGenerates} onChange={(e) => setServerGenerates(e.target.checked)}>
                Let the server generate a password
              </Checkbox>
            </Form.Item>
          )}

          {isSelf && mode === "exop" && (
            <Form.Item label="Current password" required>
              <Input.Password value={oldPw} onChange={(e) => setOldPw(e.target.value)} autoComplete="current-password" />
            </Form.Item>
          )}

          {needsPw && (
            <>
              <Form.Item label="New password" required>
                <Space.Compact style={{ width: "100%" }}>
                  <Input.Password value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password"
                    style={{ fontFamily: "monospace" }} />
                  <Tooltip title="Generate a strong random password">
                    <Button icon={<ThunderboltOutlined />} onClick={fillGenerated} />
                  </Tooltip>
                  <Tooltip title="Copy">
                    <Button icon={<CopyOutlined />} disabled={!pw} onClick={() => navigator.clipboard.writeText(pw)} />
                  </Tooltip>
                </Space.Compact>
                {pw && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Progress percent={strength.pct} showInfo={false} strokeColor={strength.color} size="small" style={{ flex: 1 }} />
                    <Text type="secondary" style={{ fontSize: 11, whiteSpace: "nowrap" }}>{strength.label} · ~{entropy} bits</Text>
                  </div>
                )}
              </Form.Item>
              <Form.Item label="Confirm" required validateStatus={mismatch ? "error" : undefined}
                help={mismatch ? "Passwords don't match" : undefined}>
                <Input.Password value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password"
                  style={{ fontFamily: "monospace" }} onPressEnter={() => canSubmit && submit()} />
              </Form.Item>
            </>
          )}

          {mode === "attribute" && (
            <Form.Item label="Hash scheme">
              <Select value={scheme} onChange={setScheme} options={HASH_SCHEME_OPTIONS} style={{ width: 220 }} />
            </Form.Item>
          )}
        </Form>
      )}
    </Modal>
  );
};

export default PasswordModal;
