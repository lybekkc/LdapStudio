import React from "react";
import { Typography } from "antd";
import dayjs from "dayjs";
import type { LdapAttribute, LdapMod } from "../../types";

const { Text } = Typography;

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function isDistinguishedName(value: string): boolean {
  return value.includes(",") && (value.includes("=") || value.startsWith("dc="));
}

export const GENERALIZED_TIME_RE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z?$/;

export function parseGeneralizedTime(value: string): dayjs.Dayjs | null {
  const m = value.match(GENERALIZED_TIME_RE);
  if (!m) return null;
  return dayjs(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
}

export function renderValueWithDate(value: string, fmt: string): React.ReactNode {
  const parsed = parseGeneralizedTime(value);
  const base = isDistinguishedName(value)
    ? <Text code style={{ fontSize: 12 }}>{value}</Text>
    : <span style={{ wordBreak: "break-all" }}>{value}</span>;
  if (!parsed) return base;
  return (
    <span>
      {value}
      <Text type="secondary" style={{ fontSize: 11, marginLeft: 8 }}>
        ({parsed.format(fmt)})
      </Text>
    </span>
  );
}

export const OC_COLORS: Record<string, string> = {
  top: "default", person: "blue", inetorgperson: "blue",
  organizationalperson: "blue", organizationalunit: "cyan",
  organization: "cyan", groupofnames: "purple", groupofuniquenames: "purple",
  domain: "geekblue", country: "green",
};
export function ocColor(oc: string) {
  return OC_COLORS[oc.toLowerCase()] ?? "blue";
}

// ─── Edit state helpers ───────────────────────────────────────────────────────

export type EditMap = Map<string, string[]>; // attrName → current values

export function buildEditMap(attrs: LdapAttribute[]): EditMap {
  const m = new Map<string, string[]>();
  for (const a of attrs) {
    if (a.name !== "objectClass") m.set(a.name, [...a.values]);
  }
  return m;
}

export function computeMods(original: LdapAttribute[], editMap: EditMap): LdapMod[] {
  const mods: LdapMod[] = [];
  const origMap = new Map(
    original.filter(a => a.name !== "objectClass").map(a => [a.name, a.values])
  );

  // Modified or deleted attributes
  for (const [name, origVals] of origMap) {
    if (!editMap.has(name)) {
      mods.push({ op: "DELETE", attr: name, values: [] });
    } else {
      const newVals = editMap.get(name)!.filter(v => v.trim() !== "");
      const same = [...origVals].sort().join("\0") === [...newVals].sort().join("\0");
      if (!same) mods.push({ op: "REPLACE", attr: name, values: newVals });
    }
  }

  // New attributes
  for (const [name, vals] of editMap) {
    if (!origMap.has(name)) {
      const clean = vals.filter(v => v.trim() !== "");
      if (clean.length > 0) mods.push({ op: "ADD", attr: name, values: clean });
    }
  }
  return mods;
}

/** Diff original objectClasses vs edited list → ADD / DELETE mods for objectClass */
export function computeOcMods(original: string[], edited: string[]): LdapMod[] {
  const mods: LdapMod[] = [];
  const origLower = new Set(original.map(s => s.toLowerCase()));
  const editLower = new Set(edited.map(s => s.toLowerCase()));

  // Added
  for (const oc of edited) {
    if (!origLower.has(oc.toLowerCase()))
      mods.push({ op: "ADD", attr: "objectClass", values: [oc] });
  }
  // Removed
  for (const oc of original) {
    if (!editLower.has(oc.toLowerCase()))
      mods.push({ op: "DELETE", attr: "objectClass", values: [oc] });
  }
  return mods;
}
