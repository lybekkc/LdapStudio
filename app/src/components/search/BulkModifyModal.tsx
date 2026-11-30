import React, { useMemo, useRef, useState } from "react";
import {
  Alert, App as AntApp, AutoComplete, Button, Input, Modal, Progress, Select, Space, Table, Tag, Tooltip, Typography,
} from "antd";
import { CopyOutlined, DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import * as api from "../../api/commands";
import { useAppStore } from "../../store/appStore";
import { SENSITIVE_ATTRS } from "../../store/persistence";
import { planForEntry, modsToLdif, type BulkOp, type BulkOpKind, type EntryPlan } from "../../utils/bulkModify";

const { Text } = Typography;

interface OpRow { key: number; op: BulkOpKind; attr: string; text: string }

type Step = "edit" | "loading" | "preview" | "running" | "done";

interface Props {
  dns: string[];
  onClose: (changed: boolean) => void;
}

const mask = (attr: string) => SENSITIVE_ATTRS.has(attr.toLowerCase());

let rowKey = 0;
const newRow = (): OpRow => ({ key: ++rowKey, op: "REPLACE", attr: "", text: "" });

const BulkModifyModal: React.FC<Props> = ({ dns, onClose }) => {
  const { modal, message } = AntApp.useApp();
  const schema = useAppStore((s) => s.schema);
  const bulkModify = useAppStore((s) => s.bulkModify);

  const [rows, setRows] = useState<OpRow[]>([newRow()]);
  const [step, setStep] = useState<Step>("edit");
  const [progress, setProgress] = useState(0);
  const [plans, setPlans] = useState<EntryPlan[]>([]);
  const [result, setResult] = useState<{ ok: string[]; failed: { dn: string; error: string }[] } | null>(null);
  const stopRef = useRef(false);

  const attrOptions = useMemo(
    () => (schema?.attributeTypes ?? [])
      .filter((a) => a.usage === "userApplications" && !a.noUserModification)
      .map((a) => ({ value: a.name }))
      .sort((a, b) => a.value.localeCompare(b.value)),
    [schema],
  );

  const ops: BulkOp[] = rows
    .filter((r) => r.attr.trim())
    .map((r) => ({
      op: r.op,
      attr: r.attr.trim(),
      values: r.text.split("\n").map((v) => v.replace(/\r$/, "")).filter((v) => v !== ""),
    }));
  const opsInvalid = ops.length === 0 || ops.some((o) => o.op !== "DELETE" && o.values.length === 0);

  const updateRow = (key: number, patch: Partial<OpRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const changing = plans.filter((p) => !p.error && p.mods.length > 0);
  const unchanged = plans.filter((p) => !p.error && p.mods.length === 0);
  const errored = plans.filter((p) => p.error);
  const ldif = changing.map((p) => modsToLdif(p.dn, p.mods, mask)).join("\n\n");

  const buildPreview = async () => {
    setStep("loading");
    setProgress(0);
    stopRef.current = false;
    const out: EntryPlan[] = [];
    for (let i = 0; i < dns.length; i++) {
      if (stopRef.current) { setStep("edit"); return; }
      try {
        const entry = await api.getEntry(dns[i]);
        out.push(planForEntry(entry, ops));
      } catch (e) {
        out.push({ dn: dns[i], mods: [], inverse: [], notes: [], error: String(e) });
      }
      setProgress(Math.round(((i + 1) / dns.length) * 100));
    }
    setPlans(out);
    setStep("preview");
  };

  const apply = () => {
    modal.confirm({
      title: `Modify ${changing.length} entr${changing.length === 1 ? "y" : "ies"}?`,
      content: "Each entry is modified separately and gets its own undo record. This cannot be undone as a single operation.",
      okText: "Apply",
      okButtonProps: { danger: true },
      onOk: async () => {
        setStep("running");
        setProgress(0);
        stopRef.current = false;
        const r = await bulkModify(
          changing,
          (done, total) => setProgress(Math.round((done / total) * 100)),
          () => stopRef.current,
        );
        setResult(r);
        setStep("done");
        if (r.failed.length === 0) message.success(`Modified ${r.ok.length} entries`);
      },
    });
  };

  const footer = (() => {
    switch (step) {
      case "edit":
        return [
          <Button key="c" onClick={() => onClose(false)}>Cancel</Button>,
          <Button key="p" type="primary" disabled={opsInvalid} onClick={buildPreview}>Preview</Button>,
        ];
      case "loading":
      case "running":
        return [<Button key="s" danger onClick={() => { stopRef.current = true; }}>Stop</Button>];
      case "preview":
        return [
          <Button key="b" onClick={() => setStep("edit")}>Back</Button>,
          <Button key="a" type="primary" danger disabled={changing.length === 0} onClick={apply}>
            Apply to {changing.length} entr{changing.length === 1 ? "y" : "ies"}
          </Button>,
        ];
      case "done":
        return [<Button key="c" type="primary" onClick={() => onClose((result?.ok.length ?? 0) > 0)}>Close</Button>];
    }
  })();

  return (
    <Modal
      open
      title={`Bulk modify — ${dns.length} selected entr${dns.length === 1 ? "y" : "ies"}`}
      width={760}
      onCancel={() => step !== "running" && onClose((result?.ok.length ?? 0) > 0)}
      maskClosable={false}
      closable={step !== "running"}
      footer={footer}
      destroyOnHidden
    >
      {step === "edit" && (
        <Space direction="vertical" style={{ width: "100%" }} size={8}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Changes are applied in order to every selected entry. One value per line.
            Use <Text code>{"{{attr}}"}</Text> to insert the entry's own value (e.g.{" "}
            <Text code>{"{{uid}}@example.com"}</Text>) or <Text code>{"{{dn}}"}</Text>.
            DELETE with no values removes the whole attribute.
          </Text>
          {rows.map((r) => (
            <div key={r.key} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
              <Select
                value={r.op}
                onChange={(op) => updateRow(r.key, { op })}
                style={{ width: 110 }}
                options={[
                  { value: "ADD", label: "Add" },
                  { value: "REPLACE", label: "Replace" },
                  { value: "DELETE", label: "Delete" },
                ]}
              />
              <AutoComplete
                value={r.attr}
                onChange={(attr) => updateRow(r.key, { attr })}
                options={attrOptions}
                placeholder="Attribute"
                style={{ width: 200 }}
                filterOption={(inp, opt) => (opt?.value as string).toLowerCase().startsWith(inp.toLowerCase())}
              />
              <Input.TextArea
                value={r.text}
                onChange={(e) => updateRow(r.key, { text: e.target.value })}
                placeholder={r.op === "DELETE" ? "(empty = delete attribute)" : "value(s), one per line"}
                autoSize={{ minRows: 1, maxRows: 6 }}
                style={{ flex: 1, fontFamily: mask(r.attr) ? undefined : "monospace", fontSize: 12 }}
              />
              <Button
                icon={<DeleteOutlined />}
                disabled={rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
              />
            </div>
          ))}
          <Button size="small" icon={<PlusOutlined />} onClick={() => setRows((rs) => [...rs, newRow()])}>
            Add change
          </Button>
        </Space>
      )}

      {(step === "loading" || step === "running") && (
        <div style={{ padding: "24px 0", textAlign: "center" }}>
          <Text>{step === "loading" ? "Reading entries…" : "Applying changes…"}</Text>
          <Progress percent={progress} />
        </div>
      )}

      {step === "preview" && (
        <Space direction="vertical" style={{ width: "100%" }} size={8}>
          <Space wrap>
            <Tag color="blue">{changing.length} will change</Tag>
            <Tag>{unchanged.length} already up to date</Tag>
            {errored.length > 0 && <Tag color="red">{errored.length} skipped (errors)</Tag>}
          </Space>
          <Table<EntryPlan>
            size="small"
            rowKey="dn"
            dataSource={plans}
            pagination={plans.length > 8 ? { pageSize: 8, size: "small" } : false}
            columns={[
              { title: "DN", dataIndex: "dn", ellipsis: true, render: (dn: string) => <Text style={{ fontSize: 11 }}>{dn}</Text> },
              {
                title: "Changes", width: 90,
                render: (_, p) => p.error ? <Tag color="red">error</Tag>
                  : p.mods.length ? <Tag color="blue">{p.mods.length} mod{p.mods.length > 1 ? "s" : ""}</Tag>
                  : <Tag>none</Tag>,
              },
              {
                title: "Notes", width: 260,
                render: (_, p) => (
                  <Text type={p.error ? "danger" : "secondary"} style={{ fontSize: 11 }}>
                    {p.error ?? p.notes.join("; ")}
                  </Text>
                ),
              },
            ]}
          />
          {ldif && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Text strong style={{ fontSize: 12 }}>LDIF preview</Text>
                <Tooltip title="Copy LDIF">
                  <Button
                    size="small"
                    type="text"
                    icon={<CopyOutlined />}
                    onClick={() => navigator.clipboard.writeText(ldif).then(() => message.success("Copied"))}
                  />
                </Tooltip>
              </div>
              <pre style={{
                maxHeight: 220, overflow: "auto", fontSize: 11, margin: 0, padding: 8,
                background: "rgba(127,127,127,0.08)", borderRadius: 4,
              }}>
                {ldif}
              </pre>
            </div>
          )}
        </Space>
      )}

      {step === "done" && result && (
        <Space direction="vertical" style={{ width: "100%" }}>
          <Alert
            type={result.failed.length ? "warning" : "success"}
            showIcon
            message={`${result.ok.length} modified, ${result.failed.length} failed` +
              (result.ok.length + result.failed.length < changing.length ? " (stopped)" : "")}
            description="Each modified entry can be reverted individually from the undo history."
          />
          {result.failed.length > 0 && (
            <Table
              size="small"
              rowKey="dn"
              dataSource={result.failed}
              pagination={false}
              scroll={{ y: 240 }}
              columns={[
                { title: "DN", dataIndex: "dn", ellipsis: true },
                { title: "Error", dataIndex: "error", render: (e: string) => <Text type="danger" style={{ fontSize: 11 }}>{e}</Text> },
              ]}
            />
          )}
        </Space>
      )}
    </Modal>
  );
};

export default BulkModifyModal;
