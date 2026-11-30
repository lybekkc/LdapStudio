// RFC 4515 LDAP search filter parsing / serialisation used by the visual filter builder.

export type CompareOp = "equals" | "contains" | "startsWith" | "endsWith" | "wildcard" | "present" | "gte" | "lte" | "approx";

export interface Condition {
  kind: "cond";
  id: string;
  attr: string;
  op: CompareOp;
  /** Unescaped value. For "wildcard", `*` is the wildcard character. */
  value: string;
}

export interface Group {
  kind: "group";
  id: string;
  /** Combine children with AND or OR */
  logic: "and" | "or";
  /** Wrap the whole group in (!...) */
  negate: boolean;
  children: FilterNode[];
}

/** Filter components the builder can't edit (e.g. extensible match) — kept verbatim. */
export interface Raw {
  kind: "raw";
  id: string;
  text: string;
}

export type FilterNode = Condition | Group | Raw;

let nextId = 0;
export const newId = () => `n${++nextId}`;

export const emptyCondition = (attr = "", op: CompareOp = "equals", value = ""): Condition =>
  ({ kind: "cond", id: newId(), attr, op, value });

export const emptyGroup = (logic: "and" | "or" = "and", children: FilterNode[] = [emptyCondition()]): Group =>
  ({ kind: "group", id: newId(), logic, negate: false, children });

// ─── Escaping ────────────────────────────────────────────────────────────────

export function escapeValue(v: string): string {
  let out = "";
  for (const ch of v) {
    switch (ch) {
      case "*":  out += "\\2a"; break;
      case "(":  out += "\\28"; break;
      case ")":  out += "\\29"; break;
      case "\\": out += "\\5c"; break;
      case "\0": out += "\\00"; break;
      default:   out += ch;
    }
  }
  return out;
}

export function unescapeValue(v: string): string {
  if (!v.includes("\\")) return v;
  const bytes: number[] = [];
  const enc = new TextEncoder();
  for (let i = 0; i < v.length; i++) {
    const hex = v.slice(i + 1, i + 3);
    if (v[i] === "\\" && /^[0-9a-fA-F]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      // Handle surrogate pairs by encoding the full code point
      const cp = v.codePointAt(i)!;
      const s = String.fromCodePoint(cp);
      bytes.push(...enc.encode(s));
      i += s.length - 1;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

// ─── Serialise ───────────────────────────────────────────────────────────────

function conditionToString(c: Condition): string {
  const a = c.attr.trim();
  const v = escapeValue(c.value);
  switch (c.op) {
    case "present":    return `(${a}=*)`;
    case "contains":   return `(${a}=*${v}*)`;
    case "startsWith": return `(${a}=${v}*)`;
    case "endsWith":   return `(${a}=*${v})`;
    case "wildcard":   return `(${a}=${c.value.split("*").map(escapeValue).join("*")})`;
    case "gte":        return `(${a}>=${v})`;
    case "lte":        return `(${a}<=${v})`;
    case "approx":     return `(${a}~=${v})`;
    default:           return `(${a}=${v})`;
  }
}

/** Is the node complete enough to serialise (attribute set, value set where needed)? */
export function isComplete(n: FilterNode): boolean {
  if (n.kind === "raw") return n.text.trim() !== "";
  if (n.kind === "cond") return n.attr.trim() !== "" && (n.op === "present" || n.value !== "");
  return n.children.some(isComplete);
}

/** Serialise a node; incomplete conditions and empty groups are skipped. */
export function toFilterString(n: FilterNode): string {
  if (n.kind === "raw") return n.text.trim();
  if (n.kind === "cond") return isComplete(n) ? conditionToString(n) : "";
  const parts = n.children.map(toFilterString).filter(Boolean);
  if (parts.length === 0) return "";
  const body = parts.length === 1 ? parts[0] : `(${n.logic === "and" ? "&" : "|"}${parts.join("")})`;
  return n.negate ? `(!${body})` : body;
}

// ─── Parse ───────────────────────────────────────────────────────────────────

export class FilterParseError extends Error {}

/** Parse a filter string. The result is always wrapped in a root group for editing. */
export function parseFilter(input: string): Group {
  const s = input.trim();
  if (!s) return emptyGroup();
  // Bare "attr=value" without parentheses is accepted by many tools
  const text = s.startsWith("(") ? s : `(${s})`;
  let pos = 0;

  const fail = (msg: string): never => { throw new FilterParseError(`${msg} at position ${pos}`); };
  const expect = (ch: string) => { if (text[pos] !== ch) fail(`Expected '${ch}'`); pos++; };

  const parseNode = (): FilterNode => {
    expect("(");
    const c = text[pos];
    let node: FilterNode;
    if (c === "&" || c === "|") {
      pos++;
      const children: FilterNode[] = [];
      while (text[pos] === "(") children.push(parseNode());
      if (children.length === 0) fail("Empty AND/OR");
      node = { kind: "group", id: newId(), logic: c === "&" ? "and" : "or", negate: false, children };
    } else if (c === "!") {
      pos++;
      const inner = parseNode();
      node = inner.kind === "group" && !inner.negate
        ? { ...inner, negate: true }
        : { kind: "group", id: newId(), logic: "and", negate: true, children: [inner] };
    } else {
      node = parseItem();
    }
    expect(")");
    return node;
  };

  const parseItem = (): FilterNode => {
    const start = pos;
    // Value runs until the closing paren (escaped parens use \28 / \29)
    let end = pos;
    while (end < text.length && text[end] !== ")") {
      if (text[end] === "(") { pos = end; fail("Unexpected '('"); }
      end++;
    }
    if (end >= text.length) { pos = end; fail("Missing ')'"); }
    const item = text.slice(start, end);
    pos = end;
    const m = item.match(/^([^=~<>()]+?)(~=|>=|<=|=)(.*)$/s);
    if (!m) { pos = start; fail("Invalid filter item"); }
    const [, attr, op, rawVal] = m!;
    if (attr.includes(":")) return { kind: "raw", id: newId(), text: `(${item})` };
    if (op === ">=") return emptyCondition(attr, "gte", unescapeValue(rawVal));
    if (op === "<=") return emptyCondition(attr, "lte", unescapeValue(rawVal));
    if (op === "~=") return emptyCondition(attr, "approx", unescapeValue(rawVal));
    if (rawVal === "*") return emptyCondition(attr, "present");
    if (!rawVal.includes("*")) return emptyCondition(attr, "equals", unescapeValue(rawVal));
    const parts = rawVal.split("*");
    const inner = parts.slice(1, -1);
    const first = parts[0], last = parts[parts.length - 1];
    if (parts.length === 3 && first === "" && last === "" && inner[0] !== "")
      return emptyCondition(attr, "contains", unescapeValue(inner[0]));
    if (parts.length === 2 && first !== "" && last === "")
      return emptyCondition(attr, "startsWith", unescapeValue(first));
    if (parts.length === 2 && first === "" && last !== "")
      return emptyCondition(attr, "endsWith", unescapeValue(last));
    return emptyCondition(attr, "wildcard", parts.map(unescapeValue).join("*"));
  };

  const node = parseNode();
  if (pos !== text.length) fail("Unexpected trailing characters");
  return node.kind === "group" ? node : { kind: "group", id: newId(), logic: "and", negate: false, children: [node] };
}

/** Validate a filter string; returns an error message or null. */
export function validateFilter(input: string): string | null {
  try { parseFilter(input); return null; }
  catch (e) { return e instanceof Error ? e.message : String(e); }
}

// ─── Tree editing helpers (immutable) ────────────────────────────────────────

export function updateNode(root: Group, id: string, fn: (n: FilterNode) => FilterNode | null): Group {
  const walk = (n: FilterNode): FilterNode | null => {
    if (n.id === id) return fn(n);
    if (n.kind !== "group") return n;
    const children = n.children.map(walk).filter((c): c is FilterNode => c !== null);
    return { ...n, children };
  };
  const out = walk(root);
  return out && out.kind === "group" ? out : emptyGroup();
}
