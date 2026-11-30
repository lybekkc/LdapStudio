// ─── Mirrors of Rust types in ldap-core/src/types.rs ────────────────────────

export type ConnectionType = "PLAIN" | "LDAPS" | "START_TLS";

export type AuthMethod =
  | { kind: "ANONYMOUS" }
  | { kind: "SIMPLE_BIND"; bind_dn: string; password: string }
  | { kind: "SASL_EXTERNAL" }
  | { kind: "SASL_GSSAPI" };

export interface TlsOptions {
  caCertPath?: string | null;
  clientCertPath?: string | null;
  clientKeyPath?: string | null;
  skipVerify?: boolean;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  connectionType: ConnectionType;
  auth: AuthMethod;
  baseDn: string | null;
  timeoutSecs: number;
  /** UI-only write guard — does not affect the actual LDAP connection */
  readOnly?: boolean;
  /** IANA Private Enterprise Number base OID (e.g. 1.3.6.1.4.1.53391.1.2.5) */
  enterpriseBaseOid?: string;
  tls?: TlsOptions;
}

export interface ServerInfo {
  vendorName: string | null;
  vendorVersion: string | null;
  namingContexts: string[];
  supportedLdapVersions: string[];
  supportedSaslMechanisms: string[];
  activeBaseDn: string;
}

export interface LdapAttribute {
  name: string;
  values: string[];
  isOperational: boolean;
}

export interface LdapEntry {
  dn: string;
  attributes: LdapAttribute[];
}

// ─── Write operations ────────────────────────────────────────────────────────

export type ModOp = "ADD" | "DELETE" | "REPLACE";

export interface LdapMod {
  op:     ModOp;
  attr:   string;
  values: string[];
}

export interface NewEntry {
  dn:         string;
  attributes: LdapMod[];  // all op=ADD
}

// ─── Sibling analysis ────────────────────────────────────────────────────────

export interface CountedItem {
  name:  string;
  count: number;
}

export type RdnValueType = "UUID" | "NUMBER" | "EMAIL" | "DN" | "FREE_TEXT";

export interface RdnPattern {
  attr:      string;
  count:     number;
  valueType: RdnValueType;
  example:   string;
}

export interface SiblingAnalysis {
  objectClasses: CountedItem[];
  attributes:    CountedItem[];
  sampleCount:   number;
  rdnPatterns:   RdnPattern[];
}

export interface SearchPage {
  entries:  LdapEntry[];
  hasMore:  boolean;
  page:     number;
  total:    number;
}

export interface DitNode {
  dn: string;
  rdn: string;
  objectClasses: string[];
  hasChildren: boolean;
}

export interface ChildrenPage {
  nodes:   DitNode[];
  hasMore: boolean;
}

// ─── Schema ───────────────────────────────────────────────────────────────────

export type ObjectClassKind = "ABSTRACT" | "STRUCTURAL" | "AUXILIARY";

export interface ObjectClass {
  oid: string;
  name: string;
  names: string[];
  description: string;
  superior: string[];
  kind: ObjectClassKind;
  mustAttrs: string[];
  mayAttrs: string[];
  obsolete: boolean;
  raw?: string;
}

export type AttributeUsage =
  | "userApplications"
  | "directoryOperation"
  | "distributedOperation"
  | "dsaOperation";

export interface AttributeType {
  oid: string;
  name: string;
  names: string[];
  description: string;
  superior: string | null;
  equality: string | null;
  ordering: string | null;
  substr: string | null;
  syntax: string | null;
  singleValue: boolean;
  collective: boolean;
  noUserModification: boolean;
  usage: AttributeUsage;
  obsolete: boolean;
  raw?: string;
}

export interface LdapSyntax {
  oid: string;
  description: string;
}

export interface MatchingRule {
  oid: string;
  name: string;
  syntaxOid: string;
}

export interface SchemaInfo {
  schemaDn: string;
  objectClasses: ObjectClass[];
  attributeTypes: AttributeType[];
  ldapSyntaxes: LdapSyntax[];
  matchingRules: MatchingRule[];
}

// ─── LDIF ────────────────────────────────────────────────────────────────────

export interface LdifEntryResult {
  dn:         string;
  /** "add" | "modify" | "delete" */
  changetype: string;
  success:    boolean;
  error:      string | null;
}

export interface LdifImportResult {
  added:    number;
  modified: number;
  deleted:  number;
  skipped:  number;
  failed:   number;
  errors:   string[];
  /** Per-entry outcomes, in LDIF order. Populated even for dry-run. */
  entries:  LdifEntryResult[];
}

// ─── App UI state ─────────────────────────────────────────────────────────────

export type AppTab = "browser" | "schema" | "search" | "compare";

// ─── Saved searches ───────────────────────────────────────────────────────────

export interface SavedSearch {
  id: string;
  name: string;
  baseDn: string;
  filter: string;
  scope: string;
  // Advanced options
  returningAttributes?: string;        // comma-separated list; empty = all user+operational
  countLimit?: number;                 // 0 = unlimited
  timeLimit?: number;                  // 0 = no limit (seconds)
  derefFindingBaseDN?: boolean;        // dereference aliases when finding base DN
  derefSearch?: boolean;               // dereference aliases during search
  referrals?: "manual" | "automatic" | "ignore";
  manageDsaIT?: boolean;
  subentries?: boolean;
}

/** Subset of SavedSearch options passed to the runtime search call */
export interface SearchRunOptions {
  returningAttributes?: string;
  countLimit?: number;
  timeLimit?: number;
  deref?: "never" | "base" | "searching" | "always";
}

// ─── Entry clipboard ──────────────────────────────────────────────────────────

export interface ClipboardEntry {
  sourceDn:     string;
  rdnAttr:      string;
  objectClasses: string[];
  /** Non-sensitive, non-operational attributes ready to paste */
  attrs: Array<{ name: string; value: string }>;
  timestamp: string;
}

// ─── Log panel ────────────────────────────────────────────────────────────────

export type LogTab = "search" | "mod";

export interface SearchLogEntry {
  id: string;
  timestamp: string;
  baseDn: string;
  filter: string;
  scope: string;
  resultCount?: number;
  durationMs?: number;
  error?: string;
}

export interface ModLogEntry {
  id: string;
  timestamp: string;
  operation: "add" | "modify" | "delete" | "rename" | "schema";
  dn: string;
  details: string;
  success: boolean;
  error?: string;
  /** Set when the change was applied to a remote/target server (not the active connection) */
  server?: string;
}

// ─── Undo history ─────────────────────────────────────────────────────────────

export type UndoOperationType = "modify" | "delete" | "add" | "rename" | "schema" | "remote_schema";

export interface UndoRecord {
  id: string;
  timestamp: string;       // ISO 8601
  dn: string;
  description: string;     // human-readable summary
  operationType: UndoOperationType;
  /** For undo of modify: mods that restore previous attribute values */
  inverseMods?: LdapMod[];
  /** For undo of delete: full entry snapshot to re-add (password attrs excluded) */
  snapshot?: { dn: string; attributes: Array<{ name: string; values: string[] }> };
  /** True if one or more password attributes were skipped in the snapshot */
  hasRedactedAttrs?: boolean;
  /** For undo of rename/move: restore the original DN */
  inverseRename?: {
    newRdn: string;
    deleteOldRdn: boolean;
    newSuperior?: string;
  };
  /** For remote (target) schema changes that cannot be undone: server name for display */
  remoteServer?: string;
  inverseSchema?: {
    schemaDn: string;
    attrName: string;   // "objectClasses" or "attributeTypes"
    oldRaw:   string;   // what to "delete" in the inverse call
    newRaw:   string;   // what to "add" in the inverse call
  };
}

// ─── Schema comparison ────────────────────────────────────────────────────────

export type DiffStatus = "added" | "removed" | "changed" | "identical";

export interface SchemaDiffItem {
  kind: "objectClass" | "attributeType";
  name: string;
  status: DiffStatus;
  changes: string[];
  sourceRaw: string | null; // raw LDIF value from source server
  targetRaw: string | null; // raw LDIF value from target server // human-readable change descriptions
}
