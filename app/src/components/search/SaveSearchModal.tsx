import React, { useCallback, useRef, useState } from "react";
import { AutoComplete, Input, Typography, Popover, Tree, Modal, Form, InputNumber, Checkbox, Radio, Divider } from "antd";
import type { TreeDataNode as DataNode } from "antd";
import { ApartmentOutlined, StarOutlined } from "@ant-design/icons";
import { v4 as uuidv4 } from "uuid";
import { useAppStore } from "../../store/appStore";
import type { SavedSearch } from "../../types";
import { buildFilterOptions } from "../FilterInput";
import { updateTree } from "./MiniDitTree";

// ─── Generate a readable default name from filter + base ─────────────────────

export function generateSearchName(filter: string, base: string): string {
  // Strip outer parens for simple filters, use filter text as hint
  const stripped = filter.replace(/^\(+|\)+$/g, "").trim();
  const hint = stripped.length > 0 && stripped.length <= 40 ? stripped : filter.slice(0, 40);
  const base_short = base.split(",")[0] ?? base;
  return `${hint} @ ${base_short}`;
}

// ─── SaveSearchModal ──────────────────────────────────────────────────────────

export interface SaveSearchModalProps {
  open: boolean;
  initial: Partial<SavedSearch> & { filter: string; baseDn: string; scope: string };
  onSave: (s: SavedSearch) => void;
  onCancel: () => void;
  schema: import("../../types").SchemaInfo | null;
}

export const SaveSearchModal: React.FC<SaveSearchModalProps> = ({ open, initial, onSave, onCancel, schema }) => {
  type FormVals = {
    name: string; baseDn: string; filter: string; scope: string;
    returningAttributes: string;
    countLimit: number; timeLimit: number;
    derefFindingBaseDN: boolean; derefSearch: boolean;
    referrals: "manual" | "automatic" | "ignore";
    manageDsaIT: boolean; subentries: boolean;
  };
  const [form] = Form.useForm<FormVals>();
  const [dnPickerOpen, setDnPickerOpen] = useState(false);
  const { loadChildren, serverInfo } = useAppStore();
  const [filterVal, setFilterVal] = useState(initial.filter);

  const [treeData, setTreeData] = useState<DataNode[]>(() => {
    if (serverInfo?.namingContexts?.length) {
      return serverInfo.namingContexts.map((nc) => ({ key: nc, title: nc, isLeaf: false }));
    }
    if (serverInfo?.activeBaseDn) {
      return [{ key: serverInfo.activeBaseDn, title: serverInfo.activeBaseDn, isLeaf: false }];
    }
    return [];
  });
  const loadedKeys = useRef<Set<string>>(new Set());

  const onLoadData = useCallback(async (node: DataNode) => {
    const dn = node.key as string;
    if (loadedKeys.current.has(dn)) return;
    const page = await loadChildren(dn);
    const childNodes: DataNode[] = page.nodes.map((c) => ({ key: c.dn, title: c.rdn, isLeaf: !c.hasChildren }));
    setTreeData((prev) => updateTree(prev, dn, childNodes));
    loadedKeys.current.add(dn);
  }, [loadChildren]);

  const handleOk = () => {
    const vals = form.getFieldsValue();
    const name = vals.name?.trim() || generateSearchName(vals.filter, vals.baseDn);
    onSave({
      id:                  initial.id ?? uuidv4(),
      name,
      baseDn:              vals.baseDn,
      filter:              vals.filter,
      scope:               vals.scope,
      returningAttributes: vals.returningAttributes?.trim() || undefined,
      countLimit:          vals.countLimit > 0 ? vals.countLimit : 0,
      timeLimit:           vals.timeLimit  > 0 ? vals.timeLimit  : 0,
      derefFindingBaseDN:  vals.derefFindingBaseDN,
      derefSearch:         vals.derefSearch,
      referrals:           vals.referrals,
      manageDsaIT:         vals.manageDsaIT,
      subentries:          vals.subentries,
    });
  };

  const isEdit = !!initial.id;

  const sectionTitle = (text: string) => (
    <Divider orientation="left" style={{ fontSize: 12, margin: "12px 0 8px", color: "#555" }}>{text}</Divider>
  );

  return (
    <Modal
      open={open}
      title={<span><StarOutlined style={{ marginRight: 6, color: "#faad14" }} />{isEdit ? "Edit saved search" : "Save search"}</span>}
      onCancel={onCancel}
      onOk={handleOk}
      okText={isEdit ? "Update" : "Save"}
      cancelText="Cancel"
      width={540}
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        size="small"
        onFinish={handleOk}
        initialValues={{
          name:               initial.name ?? "",
          baseDn:             initial.baseDn,
          filter:             initial.filter,
          scope:              initial.scope ?? "sub",
          returningAttributes: initial.returningAttributes ?? "",
          countLimit:         initial.countLimit ?? 0,
          timeLimit:          initial.timeLimit  ?? 0,
          derefFindingBaseDN: initial.derefFindingBaseDN ?? true,
          derefSearch:        initial.derefSearch ?? true,
          referrals:          initial.referrals ?? "manual",
          manageDsaIT:        initial.manageDsaIT ?? false,
          subentries:         initial.subentries  ?? false,
        }}
      >
        <Form.Item name="name" label="Search Name">
          <Input
            placeholder={generateSearchName(initial.filter, initial.baseDn)}
            autoFocus
            onPressEnter={handleOk}
          />
        </Form.Item>

        <Form.Item name="baseDn" label="Search Base" rules={[{ required: true }]}>
          <Input
            style={{ fontFamily: "monospace", fontSize: 12 }}
            addonAfter={
              <Popover
                open={dnPickerOpen}
                onOpenChange={setDnPickerOpen}
                trigger="click"
                placement="bottomRight"
                title={<span style={{ fontSize: 12 }}><ApartmentOutlined style={{ marginRight: 6 }} />Select base DN</span>}
                content={
                  <Tree
                    loadData={onLoadData}
                    treeData={treeData}
                    onSelect={(keys) => {
                      const dn = keys[0] as string | undefined;
                      if (dn) { form.setFieldValue("baseDn", dn); setDnPickerOpen(false); }
                    }}
                    style={{ minWidth: 300, maxHeight: 340, overflowY: "auto" }}
                    blockNode
                  />
                }
                overlayStyle={{ width: 340 }}
              >
                <ApartmentOutlined style={{ cursor: "pointer", color: "#1677ff" }} />
              </Popover>
            }
          />
        </Form.Item>

        <Form.Item name="filter" label="Filter" rules={[{ required: true }]}>
          <AutoComplete
            options={buildFilterOptions(filterVal, schema)}
            style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }}
            filterOption={false}
            onChange={setFilterVal}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleOk(); } }}
            {...({
              onKeyDownCapture: (e: React.KeyboardEvent) => {
                // Guard against antd AutoComplete's Escape-key quirk (see useEscapeGuard
                // in FilterInput.tsx): here the field is Form-controlled, so restore the
                // form value directly if Escape wiped it out.
                if (e.key === "Escape") {
                  const before = form.getFieldValue("filter");
                  setTimeout(() => {
                    if (before && !form.getFieldValue("filter")) {
                      form.setFieldValue("filter", before);
                      setFilterVal(before);
                    }
                  }, 0);
                }
              },
            } as any)}
            placeholder="(objectClass=*)"
          />
        </Form.Item>

        <Form.Item
          name="returningAttributes"
          label={<span>Returning Attributes <Typography.Text type="secondary" style={{ fontSize: 11, fontWeight: 400 }}>(comma-separated; empty = all)</Typography.Text></span>}
        >
          <Input
            style={{ fontFamily: "monospace", fontSize: 12 }}
            placeholder="cn, mail, sn — or * for user, + for operational"
          />
        </Form.Item>

        {sectionTitle("Scope")}
        <Form.Item name="scope" style={{ marginBottom: 0 }}>
          <Radio.Group>
            <Radio value="base">Object</Radio>
            <Radio value="one">One Level</Radio>
            <Radio value="sub">Subtree</Radio>
          </Radio.Group>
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
