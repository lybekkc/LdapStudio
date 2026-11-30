import React from "react";
import { Button, Typography } from "antd";

const { Text } = Typography;

// ─── Filter help popover ─────────────────────────────────────────────────────

export const EXAMPLES = [
  { label: "All entries",               filter: "(objectClass=*)" },
  { label: "Persons",                   filter: "(objectClass=person)" },
  { label: "inetOrgPerson",             filter: "(objectClass=inetOrgPerson)" },
  { label: "Organisational units",      filter: "(objectClass=organizationalUnit)" },
  { label: "Groups",                    filter: "(objectClass=groupOfNames)" },
  { label: "Search by cn (exact)",      filter: "(cn=John Smith)" },
  { label: "Search by cn (wildcard)",   filter: "(cn=John*)" },
  { label: "Search by email",           filter: "(mail=*@example.com)" },
  { label: "uid exists",                filter: "(uid=*)" },
  { label: "Person with cn wildcard",   filter: "(&(objectClass=person)(cn=*))" },
  { label: "Person OR group",           filter: "(|(objectClass=person)(objectClass=groupOfNames))" },
  { label: "Not disabled (AD-style)",   filter: "(!( pwdAccountLockedTime=*))" },
];

export const SYNTAX = [
  { op: "(attr=value)",    desc: "Equals" },
  { op: "(attr=*)",        desc: "Attribute present" },
  { op: "(attr=val*)",     desc: "Starts with" },
  { op: "(attr=*val*)",    desc: "Contains" },
  { op: "(attr~=value)",   desc: "Approximate match" },
  { op: "(attr>=value)",   desc: "Greater or equal" },
  { op: "(attr<=value)",   desc: "Less or equal" },
  { op: "(&(A)(B))",       desc: "AND — both must match" },
  { op: "(|(A)(B))",       desc: "OR — one of them" },
  { op: "(!(A))",          desc: "NOT — negation" },
];

export const FilterHelp: React.FC<{ onUse: (filter: string) => void }> = ({ onUse }) => (
  <div style={{ width: 420 }}>
    <Text strong style={{ fontSize: 12 }}>Example filters</Text>
    <div style={{ marginTop: 6, marginBottom: 12 }}>
      {EXAMPLES.map((ex) => (
        <div
          key={ex.filter}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "3px 0",
            borderBottom: "1px solid #f0f0f0",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 11, color: "#555", flex: "0 0 180px" }}>{ex.label}</Text>
          <Text code style={{ fontSize: 11, flex: 1 }}>{ex.filter}</Text>
          <Button
            size="small"
            type="link"
            style={{ padding: 0, fontSize: 11 }}
            onClick={() => onUse(ex.filter)}
          >
            Use
          </Button>
        </div>
      ))}
    </div>

    <Text strong style={{ fontSize: 12 }}>Syntaksreferanse</Text>
    <div style={{ marginTop: 6 }}>
      {SYNTAX.map((s) => (
        <div key={s.op} style={{ display: "flex", gap: 12, padding: "2px 0" }}>
          <Text code style={{ fontSize: 11, flex: "0 0 160px" }}>{s.op}</Text>
          <Text style={{ fontSize: 11, color: "#555" }}>{s.desc}</Text>
        </div>
      ))}
    </div>
  </div>
);
