import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  AutoComplete,
  Button,
  Checkbox,
  DatePicker,
  Input,
  Segmented,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  Divider,
} from "antd";
import { PlusOutlined, DeleteOutlined } from "@ant-design/icons";
import {
  parseFilter, toFilterString, updateNode, emptyCondition, emptyGroup, FilterParseError,
  type CompareOp, type Condition, type FilterNode, type Group, type Raw,
} from "../utils/ldapFilter";
import dayjs from "dayjs";
import type { SchemaInfo } from "../types";

const { Text } = Typography;

// LDAP Generalized Time syntax OID
const GENERALIZED_TIME_OID = "1.3.6.1.4.1.1466.115.121.1.24";

/**
 * Guards against a well-known antd/rc-select quirk: pressing Escape inside a
 * combobox-mode AutoComplete (used here for free-typed LDAP filters) silently
 * fires onChange("") to revert un-confirmed typed text, wiping out whatever
 * the user had typed. Since Escape is the natural key to dismiss the
 * suggestion dropdown while keeping the typed text, this made it very hard
 * to build/edit filters.
 *
 * Fix: capture the Escape keydown on a wrapping element (capture phase runs
 * before rc-select's own target-phase handler that triggers the reverting
 * onChange), set a flag, and have the guarded onChange ignore the very next
 * change call it causes.
 */
export function useEscapeGuard() {
  const flag = useRef(false);
  const onKeyDownCapture = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      flag.current = true;
      // Safety net: if no onChange follows (e.g. dropdown was already closed), clear the flag.
      setTimeout(() => { flag.current = false; }, 0);
    }
  }, []);
  const guard = useCallback(<T,>(setter: (v: T) => void) => (v: T) => {
    if (flag.current) { flag.current = false; return; }
    setter(v);
  }, []);
  return { onKeyDownCapture, guard };
}

/** Returns true if the attribute uses GeneralizedTime syntax, using schema when available. */
function isDateAttr(attrName: string, schema: SchemaInfo | null): boolean {
  if (schema) {
    const nameLower = attrName.toLowerCase();
    const def = schema.attributeTypes.find((a) =>
      a.names.some((n) => n.toLowerCase() === nameLower) ||
      a.name.toLowerCase() === nameLower
    );
    if (def) return def.syntax === GENERALIZED_TIME_OID;
    // Attribute not in schema — fall through to heuristic below
  }
  // Schema not loaded yet: name heuristic as fallback
  const name = attrName.toLowerCase();
  return name.includes("timestamp") || name.includes("time") || name.includes("date") || name.includes("expir");
}

/** Format a dayjs value as LDAP Generalized Time: 20260101120000Z */
function toGeneralizedTime(d: dayjs.Dayjs): string {
  return d.format("YYYYMMDDHHmmss") + "Z";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Parse the last incomplete clause being typed, e.g. "(cn" or "(objectClass=per" */
function parseCurrentClause(value: string): {
  beforeClause: string;
  attrPart: string;
  eqFound: boolean;
  valuePart: string;
  hasOpenClause: boolean;
} {
  // Find the last '(' without a matching ')'
  let depth = 0;
  let clauseStart = -1;
  for (let i = value.length - 1; i >= 0; i--) {
    if (value[i] === ")") depth++;
    else if (value[i] === "(") {
      if (depth === 0) { clauseStart = i; break; }
      depth--;
    }
  }
  if (clauseStart === -1) return { beforeClause: value, attrPart: "", eqFound: false, valuePart: "", hasOpenClause: false };

  const clause = value.slice(clauseStart + 1);
  const beforeClause = value.slice(0, clauseStart + 1);
  const eqIdx = clause.indexOf("=");

  if (eqIdx === -1) {
    return { beforeClause, attrPart: clause, eqFound: false, valuePart: "", hasOpenClause: true };
  }
  return {
    beforeClause,
    attrPart: clause.slice(0, eqIdx),
    eqFound: true,
    valuePart: clause.slice(eqIdx + 1),
    hasOpenClause: true,
  };
}

/** Build AutoComplete options based on current filter string + schema */
export function buildFilterOptions(
  value: string,
  schema: SchemaInfo | null,
): { value: string; label: React.ReactNode }[] {
  if (!schema) return [];

  const { beforeClause, attrPart, eqFound, valuePart, hasOpenClause } = parseCurrentClause(value);

  if (!eqFound) {
    // Only suggest when inside an open, unmatched clause
    if (!hasOpenClause) return [];

    // Suggest attribute names
    const partial = attrPart.toLowerCase();
    return schema.attributeTypes
      .filter((at) => at.name.toLowerCase().startsWith(partial))
      .slice(0, 20)
      .map((at) => ({
        value: beforeClause + at.name + "=",
        label: (
          <span>
            <Text code style={{ fontSize: 11 }}>{at.name}</Text>
            {at.description && (
              <Text type="secondary" style={{ fontSize: 11, marginLeft: 8 }}>
                {at.description.slice(0, 50)}
              </Text>
            )}
          </span>
        ),
      }));
  }

  const attr = attrPart.toLowerCase();

  if (attr === "objectclass") {
    // Suggest object class names
    const partial = valuePart.toLowerCase();
    return schema.objectClasses
      .filter((oc) => oc.name.toLowerCase().startsWith(partial))
      .slice(0, 20)
      .map((oc) => ({
        value: beforeClause + attrPart + "=" + oc.name + ")",
        label: (
          <span>
            <Text code style={{ fontSize: 11 }}>{oc.name}</Text>
            <Tag
              color={oc.kind === "STRUCTURAL" ? "blue" : oc.kind === "AUXILIARY" ? "purple" : "default"}
              style={{ marginLeft: 6, fontSize: 10 }}
            >
              {oc.kind}
            </Tag>
            {oc.description && (
              <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>
                {oc.description.slice(0, 40)}
              </Text>
            )}
          </span>
        ),
      }));
  }

  return [];
}

// ─── Visual filter builder (AND / OR / NOT tree) ─────────────────────────────

const OP_OPTIONS: { value: CompareOp; label: string }[] = [
  { value: "equals",     label: "= equals" },
  { value: "contains",   label: "contains" },
  { value: "startsWith", label: "starts with" },
  { value: "endsWith",   label: "ends with" },
  { value: "wildcard",   label: "wildcard (*)" },
  { value: "present",    label: "is present" },
  { value: "gte",        label: ">= gte" },
  { value: "lte",        label: "<= lte" },
  { value: "approx",     label: "~= approx" },
];

interface BuilderCtx {
  schema: SchemaInfo | null;
  attrOptions: { value: string; label: string }[];
  change: (id: string, fn: (n: FilterNode) => FilterNode | null) => void;
}

const ConditionRow: React.FC<{ node: Condition; ctx: BuilderCtx }> = ({ node, ctx }) => {
  const attrGuard = useEscapeGuard();
  const valGuard = useEscapeGuard();
  const set = (patch: Partial<Condition>) => ctx.change(node.id, (n) => ({ ...(n as Condition), ...patch }));
  const dateAttr = node.attr !== "" && isDateAttr(node.attr, ctx.schema) && ["equals", "gte", "lte"].includes(node.op);
  const valOptions = node.attr.toLowerCase() === "objectclass"
    ? (ctx.schema?.objectClasses ?? [])
        .filter((oc) => !node.value || oc.name.toLowerCase().startsWith(node.value.toLowerCase()))
        .slice(0, 30)
        .map((oc) => ({ value: oc.name, label: `${oc.name} [${oc.kind}]` }))
    : [];

  return (
    <Space.Compact style={{ width: "100%" }} size="small">
      <AutoComplete
        value={node.attr}
        onChange={attrGuard.guard((v: string) => set({ attr: v }))}
        {...({ onKeyDownCapture: attrGuard.onKeyDownCapture } as any)}
        options={ctx.attrOptions}
        placeholder="Attribute"
        size="small"
        style={{ width: "38%" }}
        status={node.attr.trim() === "" ? "warning" : undefined}
        filterOption={(inp, opt) => (opt?.value as string)?.toLowerCase().includes(inp.toLowerCase())}
      />
      <Select
        value={node.op}
        onChange={(op) => set({ op })}
        size="small"
        style={{ width: "24%" }}
        options={OP_OPTIONS}
        popupMatchSelectWidth={false}
      />
      {dateAttr ? (
        <DatePicker
          key={node.id}
          showTime={{ format: "HH:mm:ss" }}
          format="YYYY-MM-DD HH:mm:ss"
          placeholder={node.value || "Pick date & time"}
          size="small"
          style={{ width: "32%" }}
          onChange={(d) => set({ value: d ? toGeneralizedTime(d) : "" })}
        />
      ) : (
        <AutoComplete
          value={node.value}
          onChange={valGuard.guard((v: string) => set({ value: v }))}
          {...({ onKeyDownCapture: valGuard.onKeyDownCapture } as any)}
          options={valOptions}
          placeholder={node.op === "wildcard" ? "e.g. J*n*" : "Value"}
          size="small"
          style={{ width: "32%" }}
          disabled={node.op === "present"}
        />
      )}
      <Tooltip title="Remove condition">
        <Button size="small" icon={<DeleteOutlined />} onClick={() => ctx.change(node.id, () => null)} />
      </Tooltip>
    </Space.Compact>
  );
};

const GroupBox: React.FC<{ node: Group; ctx: BuilderCtx; isRoot?: boolean }> = ({ node, ctx, isRoot }) => {
  const add = (child: FilterNode) =>
    ctx.change(node.id, (n) => ({ ...(n as Group), children: [...(n as Group).children, child] }));
  const color = node.negate ? "#ff4d4f" : node.logic === "and" ? "#1677ff" : "#722ed1";

  return (
    <div style={{ borderLeft: `3px solid ${color}`, paddingLeft: 8, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <Checkbox
          checked={node.negate}
          onChange={(e) => ctx.change(node.id, (n) => ({ ...(n as Group), negate: e.target.checked }))}
        >
          <Text style={{ fontSize: 11 }}>NOT</Text>
        </Checkbox>
        <Segmented
          size="small"
          value={node.logic}
          onChange={(v) => ctx.change(node.id, (n) => ({ ...(n as Group), logic: v as "and" | "or" }))}
          options={[{ value: "and", label: "AND (all)" }, { value: "or", label: "OR (any)" }]}
        />
        <div style={{ flex: 1 }} />
        <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => add(emptyCondition())}>Condition</Button>
        <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => add(emptyGroup(node.logic === "and" ? "or" : "and"))}>Group</Button>
        {!isRoot && (
          <Tooltip title="Remove group">
            <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => ctx.change(node.id, () => null)} />
          </Tooltip>
        )}
      </div>
      {node.children.length === 0 && <Text type="secondary" style={{ fontSize: 11 }}>Empty group</Text>}
      {node.children.map((c) =>
        c.kind === "group" ? <GroupBox key={c.id} node={c} ctx={ctx} />
        : c.kind === "cond" ? <ConditionRow key={c.id} node={c} ctx={ctx} />
        : (
          <Space.Compact key={c.id} style={{ width: "100%" }} size="small">
            <Input
              size="small"
              value={c.text}
              onChange={(e) => ctx.change(c.id, (n) => ({ ...(n as Raw), text: e.target.value }))}
              style={{ fontFamily: "monospace", fontSize: 11 }}
              addonBefore={<Tooltip title="Extensible match — edited as text">raw</Tooltip>}
            />
            <Button size="small" icon={<DeleteOutlined />} onClick={() => ctx.change(c.id, () => null)} />
          </Space.Compact>
        ),
      )}
    </div>
  );
};

interface FilterBuilderProps {
  schema: SchemaInfo | null;
  currentFilter: string;
  enterpriseBaseOid: string | null;
  onUpdate: (newFilter: string) => void; // update filter, stay open
  onCommit: (newFilter: string) => void; // update filter + close
}

const DEFAULT_FILTER = "(objectClass=*)";

function initialTree(filter: string): { root: Group; error: string | null } {
  const f = filter.trim();
  if (!f || f === DEFAULT_FILTER) return { root: emptyGroup(), error: null };
  try {
    return { root: parseFilter(f), error: null };
  } catch (e) {
    return { root: emptyGroup(), error: e instanceof FilterParseError ? e.message : String(e) };
  }
}

export const FilterBuilder: React.FC<FilterBuilderProps> = ({ schema, currentFilter, enterpriseBaseOid, onUpdate, onCommit }) => {
  const [{ root, error }, setState] = useState(() => initialTree(currentFilter));
  const lastEmitted = useRef<string | null>(null);

  // Re-sync when the filter text was changed outside the builder (typed, template, history…)
  useEffect(() => {
    if (currentFilter !== lastEmitted.current) setState(initialTree(currentFilter));
  }, [currentFilter]);

  const attrOptions = useMemo(() => {
    const rank = (at: SchemaInfo["attributeTypes"][number]) => {
      if (enterpriseBaseOid && at.oid.startsWith(enterpriseBaseOid)) return 0;
      if (at.usage !== "userApplications") return 1;
      return 2;
    };
    return (schema?.attributeTypes ?? [])
      .slice()
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .map((at) => ({
        value: at.name,
        label: rank(at) === 0 ? `★ ${at.name}` : rank(at) === 1 ? `${at.name} ⚙` : at.name,
      }));
  }, [schema, enterpriseBaseOid]);

  const output = toFilterString(root);

  const ctx: BuilderCtx = {
    schema,
    attrOptions,
    change: (id, fn) => {
      const next = updateNode(root, id, fn);
      setState({ root: next, error: null });
      const s = toFilterString(next);
      if (s) {
        lastEmitted.current = s;
        onUpdate(s);
      }
    },
  };

  const quickTemplates = [
    "(objectClass=person)",
    "(objectClass=inetOrgPerson)",
    "(objectClass=organizationalUnit)",
    "(objectClass=groupOfNames)",
    "(&(objectClass=person)(!(mail=*)))",
    "(&(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))",
  ];

  return (
    <div style={{ width: 540, display: "flex", flexDirection: "column", gap: 8 }}>
      {error && (
        <Text type="warning" style={{ fontSize: 11 }}>
          Current filter couldn't be parsed ({error}) — starting with an empty builder.
        </Text>
      )}

      <div style={{ maxHeight: 360, overflowY: "auto", paddingRight: 4 }}>
        <GroupBox node={root} ctx={ctx} isRoot />
      </div>

      <div style={{ background: "rgba(127,127,127,0.1)", padding: "4px 8px", borderRadius: 4, wordBreak: "break-all" }}>
        <Text type="secondary" style={{ fontSize: 11 }}>Filter: </Text>
        <Text code copyable={!!output} style={{ fontSize: 11 }}>{output || "—"}</Text>
      </div>

      <Space style={{ justifyContent: "flex-end", width: "100%" }}>
        <Button
          size="small"
          onClick={() => {
            setState({ root: emptyGroup(), error: null });
            lastEmitted.current = DEFAULT_FILTER;
            onUpdate(DEFAULT_FILTER);
          }}
        >
          Clear
        </Button>
        <Button size="small" type="primary" disabled={!output} onClick={() => onCommit(output)}>
          Done
        </Button>
      </Space>

      <Divider style={{ margin: "2px 0" }} />

      <div>
        <Text type="secondary" style={{ fontSize: 11 }}>Quick templates:</Text>
        <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {quickTemplates.map((t) => (
            <Tag
              key={t}
              style={{ cursor: "pointer", fontFamily: "monospace", fontSize: 10 }}
              onClick={() => onCommit(t)}
            >
              {t}
            </Tag>
          ))}
        </div>
      </div>
    </div>
  );
};
