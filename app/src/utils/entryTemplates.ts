import type { SchemaInfo } from "../types";

/**
 * Entry templates pre-fill the "New entry" drawer with objectClasses, an RDN
 * attribute and a set of attributes. `derive` fills in attributes computed from
 * other values (e.g. cn from givenName + sn) unless the user has edited them.
 */
export interface EntryTemplate {
  id: string;
  label: string;
  description?: string;
  rdnAttr: string;
  objectClasses: string[];
  /** Attribute name → default value ("" = empty but shown) */
  attrs: Record<string, string>;
  /** Built-in templates can't be deleted */
  builtin?: boolean;
  /** Derived attribute values (attr → value) computed from current values */
  derive?: (v: Record<string, string>) => Record<string, string>;
}

const lowerAscii = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/æ/gi, "ae").replace(/ø/gi, "o").replace(/å/gi, "a")
    .toLowerCase().replace(/[^a-z0-9._-]/g, "");

const fullName = (v: Record<string, string>) =>
  [v.givenName, v.sn].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");

export const BUILTIN_TEMPLATES: EntryTemplate[] = [
  {
    id: "user-inetorgperson",
    label: "User (inetOrgPerson)",
    description: "Standard person with login name and e-mail",
    builtin: true,
    rdnAttr: "uid",
    objectClasses: ["top", "person", "organizationalPerson", "inetOrgPerson"],
    attrs: { givenName: "", sn: "", cn: "", displayName: "", mail: "", userPassword: "" },
    derive: (v) => {
      const cn = fullName(v);
      const uid = lowerAscii(((v.givenName ?? "").trim().split(/\s+/)[0] ?? "") +
        ((v.sn ?? "").trim() ? "." + (v.sn ?? "").trim().split(/\s+/).pop() : ""));
      return { cn, displayName: cn, uid };
    },
  },
  {
    id: "user-posix",
    label: "POSIX user (inetOrgPerson + posixAccount)",
    description: "Unix login account with uid/gid numbers and home directory",
    builtin: true,
    rdnAttr: "uid",
    objectClasses: ["top", "person", "organizationalPerson", "inetOrgPerson", "posixAccount"],
    attrs: {
      givenName: "", sn: "", cn: "", mail: "", uidNumber: "", gidNumber: "",
      homeDirectory: "", loginShell: "/bin/bash", userPassword: "",
    },
    derive: (v) => {
      const cn = fullName(v);
      const uid = lowerAscii(((v.givenName ?? "").trim()[0] ?? "") + ((v.sn ?? "").trim().split(/\s+/).pop() ?? ""));
      // Follows the current uid (derived or typed); converges on the next pass
      const home = (v.uid ?? "").trim();
      return { cn, uid, homeDirectory: home ? `/home/${home}` : "" };
    },
  },
  {
    id: "group-groupofnames",
    label: "Group (groupOfNames)",
    description: "Static group with member DNs",
    builtin: true,
    rdnAttr: "cn",
    objectClasses: ["top", "groupOfNames"],
    attrs: { description: "", member: "" },
  },
  {
    id: "group-groupofuniquenames",
    label: "Group (groupOfUniqueNames)",
    builtin: true,
    rdnAttr: "cn",
    objectClasses: ["top", "groupOfUniqueNames"],
    attrs: { description: "", uniqueMember: "" },
  },
  {
    id: "group-posix",
    label: "POSIX group",
    builtin: true,
    rdnAttr: "cn",
    objectClasses: ["top", "posixGroup"],
    attrs: { gidNumber: "", description: "" },
  },
  {
    id: "ou",
    label: "Organizational unit",
    builtin: true,
    rdnAttr: "ou",
    objectClasses: ["top", "organizationalUnit"],
    attrs: { description: "" },
  },
];

/** Templates whose objectClasses all exist in the server schema */
export function availableTemplates(templates: EntryTemplate[], schema: SchemaInfo | null): EntryTemplate[] {
  if (!schema) return templates;
  const known = new Set<string>();
  for (const oc of schema.objectClasses) {
    known.add(oc.name.toLowerCase());
    for (const n of oc.names) known.add(n.toLowerCase());
  }
  return templates.filter((t) => t.objectClasses.every((oc) => known.has(oc.toLowerCase())));
}

/**
 * Apply derivations: computed values only overwrite attributes the user hasn't
 * touched (tracked in `edited`).
 */
export function applyDerived(
  tpl: EntryTemplate | null,
  values: Record<string, string>,
  edited: Set<string>,
): Record<string, string> {
  if (!tpl?.derive) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tpl.derive(values))) {
    if (!edited.has(k) && values[k] !== v) out[k] = v;
  }
  return out;
}

const DN_RE = /^\s*[A-Za-z][\w-]*(\.\d+)*\s*=\s*[^,]+(\s*,\s*[A-Za-z][\w-]*\s*=\s*[^,]+)*\s*$/;
const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMERIC_ATTRS = new Set(["uidnumber", "gidnumber", "employeenumber_numeric"]);
const DN_ATTRS = new Set(["member", "uniquemember", "manager", "seealso", "owner", "secretary"]);

/** Light syntax validation; returns an error message or null */
export function validateAttrValue(attr: string, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  const a = attr.toLowerCase();
  if (NUMERIC_ATTRS.has(a) && !/^\d+$/.test(v)) return `${attr} must be a non-negative integer`;
  if (a === "mail" && !MAIL_RE.test(v)) return `${attr} is not a valid e-mail address`;
  if (DN_ATTRS.has(a) && !DN_RE.test(v)) return `${attr} must be a DN (e.g. uid=jdoe,ou=people,dc=example,dc=org)`;
  if (a === "homedirectory" && !/^(\/|[A-Za-z]:\\|\\\\)/.test(v)) return `${attr} must be an absolute path`;
  return null;
}

/** Turn current drawer state into a user template (values of sensitive attrs dropped) */
export function templateFromForm(
  label: string,
  rdnAttr: string,
  objectClasses: string[],
  attrs: Map<string, string>,
  isSensitive: (attr: string) => boolean,
): EntryTemplate {
  const out: Record<string, string> = {};
  for (const [k, v] of attrs) if (k !== rdnAttr) out[k] = isSensitive(k) ? "" : v;
  return {
    id: `user-${Date.now().toString(36)}`,
    label: label.trim(),
    rdnAttr,
    objectClasses: [...objectClasses],
    attrs: out,
  };
}
