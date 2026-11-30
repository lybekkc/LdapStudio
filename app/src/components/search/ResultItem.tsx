import React from "react";
import { Checkbox, Tag, Typography } from "antd";
import { FileTextOutlined } from "@ant-design/icons";
import type { LdapEntry } from "../../types";

const { Text } = Typography;

// ─── Compact result item ──────────────────────────────────────────────────────

export const ResultItem: React.FC<{
  entry: LdapEntry;
  selected: boolean;
  showOc: boolean;
  onClick: () => void;
  /** When defined, a checkbox for bulk selection is shown */
  checked?: boolean;
  onCheck?: (checked: boolean, shiftKey: boolean) => void;
}> = ({
  entry,
  selected,
  showOc,
  onClick,
  checked,
  onCheck,
}) => {
  const rdn = entry.dn.split(",")[0] ?? entry.dn;
  const rest = entry.dn.slice(rdn.length + 1);
  const ocs = entry.attributes.find((a) => a.name === "objectClass")?.values ?? [];

  return (
    <div
      onClick={onClick}
      style={{
        padding: "6px 12px",
        cursor: "pointer",
        borderLeft: selected ? "3px solid #1677ff" : "3px solid transparent",
        background: selected ? "#e6f4ff" : "transparent",
        borderBottom: "1px solid #f0f0f0",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {checked !== undefined ? (
          <Checkbox
            checked={checked}
            onClick={(e) => {
              e.stopPropagation();
              onCheck?.(!checked, e.shiftKey);
            }}
          />
        ) : (
          <FileTextOutlined style={{ color: "#1677ff", flexShrink: 0 }} />
        )}
        <Text strong style={{ fontSize: 12 }}>{rdn}</Text>
        {showOc && ocs.slice(0, 2).map((oc) => (
          <Tag key={oc} color="blue" style={{ fontSize: 10, margin: 0 }}>{oc}</Tag>
        ))}
      </div>
      {rest && (
        <Text
          type="secondary"
          style={{ fontSize: 10, marginLeft: 22, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {rest}
        </Text>
      )}
    </div>
  );
};
