import React from "react";
import { Input, Button, Typography, Modal, Form, InputNumber, Checkbox, Radio, Divider } from "antd";
import { SlidersOutlined } from "@ant-design/icons";
import type { SavedSearch, SearchRunOptions } from "../../types";

// ─── Advanced one-off search options ─────────────────────────────────────────

export interface AdvancedState {
  returningAttributes: string;
  countLimit: number;
  timeLimit: number;
  derefFindingBaseDN: boolean;
  derefSearch: boolean;
  referrals: "manual" | "automatic" | "ignore";
  manageDsaIT: boolean;
  subentries: boolean;
}

export const DEFAULT_ADVANCED: AdvancedState = {
  returningAttributes: "",
  countLimit: 0,
  timeLimit: 0,
  derefFindingBaseDN: true,
  derefSearch: true,
  referrals: "manual",
  manageDsaIT: false,
  subentries: false,
};

export function isDefaultAdvanced(s: AdvancedState): boolean {
  return (
    !s.returningAttributes &&
    s.countLimit === 0 &&
    s.timeLimit  === 0 &&
    s.derefFindingBaseDN &&
    s.derefSearch &&
    s.referrals === "manual" &&
    !s.manageDsaIT &&
    !s.subentries
  );
}

export function advancedToRunOptions(s: AdvancedState): SearchRunOptions | undefined {
  if (isDefaultAdvanced(s)) return undefined;
  const deref: SearchRunOptions["deref"] =
    s.derefFindingBaseDN && s.derefSearch ? "always"
    : s.derefFindingBaseDN               ? "base"
    : s.derefSearch                      ? "searching"
    :                                      "never";
  return {
    returningAttributes: s.returningAttributes || undefined,
    countLimit:          s.countLimit || undefined,
    timeLimit:           s.timeLimit  || undefined,
    deref,
  };
}

export interface AdvancedOptionsModalProps {
  open: boolean;
  value: AdvancedState;
  onOk: (s: AdvancedState) => void;
  onCancel: () => void;
}

export const AdvancedOptionsModal: React.FC<AdvancedOptionsModalProps> = ({ open, value, onOk, onCancel }) => {
  const [form] = Form.useForm<AdvancedState>();

  const sectionTitle = (text: string) => (
    <Divider orientation="left" style={{ fontSize: 12, margin: "12px 0 8px", color: "#555" }}>{text}</Divider>
  );

  const handleReset = () => form.setFieldsValue(DEFAULT_ADVANCED);

  return (
    <Modal
      open={open}
      title={<span><SlidersOutlined style={{ marginRight: 6 }} />Advanced Search Options</span>}
      onCancel={onCancel}
      onOk={() => onOk(form.getFieldsValue())}
      okText="Apply"
      cancelText="Cancel"
      width={480}
      destroyOnClose
      footer={(_, { OkBtn, CancelBtn }) => (
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <Button size="small" onClick={handleReset}>Reset to defaults</Button>
          <span style={{ display: "flex", gap: 8 }}><CancelBtn /><OkBtn /></span>
        </div>
      )}
    >
      <Form form={form} layout="vertical" size="small" initialValues={value}>

        <Form.Item
          name="returningAttributes"
          label={<span>Returning Attributes <Typography.Text type="secondary" style={{ fontSize: 11, fontWeight: 400 }}>(comma-separated; empty = all)</Typography.Text></span>}
        >
          <Input
            style={{ fontFamily: "monospace", fontSize: 12 }}
            placeholder="cn, mail, sn — or * for user, + for operational"
          />
        </Form.Item>

        {sectionTitle("Controls")}
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <Form.Item name="manageDsaIT" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Checkbox>ManageDsaIT</Checkbox>
          </Form.Item>
          <Form.Item name="subentries" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Checkbox>Subentries</Checkbox>
          </Form.Item>
        </div>

        {sectionTitle("Limits")}
        <div style={{ display: "flex", gap: 24 }}>
          <Form.Item name="countLimit" label="Count Limit" style={{ marginBottom: 0, flex: 1 }}>
            <InputNumber min={0} style={{ width: "100%" }} addonAfter={<Typography.Text type="secondary" style={{ fontSize: 11 }}>0 = unlimited</Typography.Text>} />
          </Form.Item>
          <Form.Item name="timeLimit" label="Time Limit (s)" style={{ marginBottom: 0, flex: 1 }}>
            <InputNumber min={0} style={{ width: "100%" }} addonAfter={<Typography.Text type="secondary" style={{ fontSize: 11 }}>0 = unlimited</Typography.Text>} />
          </Form.Item>
        </div>

        {sectionTitle("Aliases Dereferencing")}
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <Form.Item name="derefFindingBaseDN" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Checkbox>Finding Base DN</Checkbox>
          </Form.Item>
          <Form.Item name="derefSearch" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Checkbox>Search</Checkbox>
          </Form.Item>
        </div>

        {sectionTitle("Referrals Handling")}
        <Form.Item name="referrals" style={{ marginBottom: 0 }}>
          <Radio.Group>
            <Radio value="manual">Follow Referrals manually</Radio>
            <Radio value="automatic">Follow Referrals automatically</Radio>
            <Radio value="ignore">Ignore Referrals</Radio>
          </Radio.Group>
        </Form.Item>

      </Form>
    </Modal>
  );
};

// ─── Map SavedSearch advanced options to runtime SearchRunOptions ─────────────

export function savedSearchToRunOptions(s: SavedSearch): SearchRunOptions | undefined {
  const base = s.derefFindingBaseDN ?? true;
  const search = s.derefSearch ?? true;
  const deref: SearchRunOptions["deref"] =
    base && search ? "always"
    : base          ? "base"
    : search        ? "searching"
    :                 "never";

  const opts: SearchRunOptions = {
    returningAttributes: s.returningAttributes,
    countLimit:          s.countLimit,
    timeLimit:           s.timeLimit,
    deref:               deref !== "always" || (!base && !search) ? deref : "always",
  };
  // Return undefined if all options are default (avoids sending unnecessary params)
  const isDefault =
    !opts.returningAttributes &&
    !opts.countLimit &&
    !opts.timeLimit &&
    opts.deref === "always";
  return isDefault ? undefined : opts;
}
