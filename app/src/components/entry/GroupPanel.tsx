import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  App as AntApp, AutoComplete, Button, Empty, Input, List, Modal, Popconfirm, Space, Spin, Tag, Tooltip, Typography,
} from "antd";
import {
  TeamOutlined, UserOutlined, DeleteOutlined, PlusOutlined, ApartmentOutlined, ReloadOutlined,
} from "@ant-design/icons";
import type { LdapEntry, LdapMod } from "../../types";
import * as api from "../../api/commands";
import {
  groupKind, groupKindOf, groupMembers, membershipFilter, groupSearchFilter, memberSearchFilter,
  memberValue, addMemberMod, removeMemberMod, rdnValue, sameDn, expandNested,
} from "../../utils/groups";

const { Text } = Typography;

interface Props {
  entry: LdapEntry;
  baseDn: string | null | undefined;
  readOnly: boolean;
  onNavigate: (dn: string) => void;
  onModify: (dn: string, mods: LdapMod[]) => Promise<void>;
}

const attr = (e: LdapEntry, name: string) =>
  e.attributes.find((a) => a.name.toLowerCase() === name.toLowerCase())?.values ?? [];

const label = (e: LdapEntry) =>
  attr(e, "displayName")[0] ?? attr(e, "cn")[0] ?? attr(e, "uid")[0] ?? rdnValue(e.dn);

/** Debounced directory search used by the "add" pickers. */
function useLookup(base: string | null | undefined, makeFilter: (q: string) => string) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<LdapEntry[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!base || q.length < 2) { setHits([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api.quickSearch(base, makeFilter(q), 25);
        if (!cancelled) setHits(r);
      } catch { if (!cancelled) setHits([]); }
      finally { if (!cancelled) setLoading(false); }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [base, query, makeFilter]);
  return { query, setQuery, hits, loading };
}

const PAGE = 50;

// ─── Group view: members ─────────────────────────────────────────────────────

const MembersView: React.FC<Props> = ({ entry, baseDn, readOnly, onNavigate, onModify }) => {
  const { message } = AntApp.useApp();
  const kind = groupKind(entry)!;
  const members = groupMembers(entry);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [resolved, setResolved] = useState<Record<string, LdapEntry | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [nested, setNested] = useState<{ users: string[]; groups: string[]; truncated: boolean } | null>(null);
  const [nestedLoading, setNestedLoading] = useState(false);
  const lookup = useLookup(baseDn, memberSearchFilter);

  useEffect(() => { setResolved({}); setPage(1); setNested(null); }, [entry.dn]);

  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? members.filter((m) => m.toLowerCase().includes(f)) : members;
  }, [members, filter]);
  const visible = filtered.slice((page - 1) * PAGE, page * PAGE);

  // Resolve the visible page of DN members to show names and mark nested groups
  useEffect(() => {
    if (!kind.dnValued) return;
    const todo = visible.filter((dn) => !(dn in resolved));
    if (!todo.length) return;
    let cancelled = false;
    (async () => {
      const out: Record<string, LdapEntry | null> = {};
      for (let i = 0; i < todo.length; i += 8) {
        const batch = todo.slice(i, i + 8);
        const r = await Promise.all(batch.map((dn) => api.getEntry(dn).catch(() => null)));
        batch.forEach((dn, j) => { out[dn] = r[j]; });
        if (cancelled) return;
      }
      setResolved((prev) => ({ ...prev, ...out }));
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.join("\n"), kind.dnValued]);

  const run = async (key: string, mods: LdapMod[], ok: string) => {
    setBusy(key);
    try { await onModify(entry.dn, mods); message.success(ok); }
    catch (e) { message.error(String(e)); }
    finally { setBusy(null); }
  };

  const addMember = (hit: LdapEntry) => {
    const v = memberValue(kind, hit);
    if (!v) { message.error("Selected entry has no uid (required for posixGroup)"); return; }
    if (members.some((m) => (kind.dnValued ? sameDn(m, v) : m === v))) { message.info("Already a member"); return; }
    lookup.setQuery("");
    run("add", [addMemberMod(kind, v)], `Added ${label(hit)}`);
  };

  const showNested = async () => {
    setNestedLoading(true);
    try { setNested(await expandNested(entry.dn, (dn) => api.getEntry(dn).catch(() => null))); }
    finally { setNestedLoading(false); }
  };

  return (
    <div style={{ padding: 12 }}>
      <Space wrap style={{ marginBottom: 8 }}>
        <Tag color="blue">{kind.attr}</Tag>
        <Text type="secondary">{members.length} member{members.length === 1 ? "" : "s"}</Text>
        {kind.dynamic && <Tag color="purple">dynamic (memberURL)</Tag>}
        {kind.dnValued && (
          <Button size="small" icon={<ApartmentOutlined />} loading={nestedLoading} onClick={showNested}>
            Effective members (nested)
          </Button>
        )}
      </Space>
      {kind.dynamic && attr(entry, "memberURL").map((u) => (
        <div key={u}><Text code style={{ fontSize: 11 }}>{u}</Text></div>
      ))}

      {!readOnly && (
        <AutoComplete
          style={{ width: "100%", margin: "8px 0" }}
          value={lookup.query}
          onSearch={lookup.setQuery}
          onChange={lookup.setQuery}
          onSelect={(dn: string) => { const h = lookup.hits.find((x) => x.dn === dn); if (h) addMember(h); }}
          notFoundContent={lookup.loading ? <Spin size="small" /> : lookup.query.trim().length >= 2 ? "No matches" : null}
          options={lookup.hits.map((h) => ({
            value: h.dn,
            label: (
              <div>
                {groupKindOf(attr(h, "objectClass")) ? <TeamOutlined /> : <UserOutlined />} {label(h)}
                <div><Text type="secondary" style={{ fontSize: 11 }}>{h.dn}</Text></div>
              </div>
            ),
          }))}
        >
          <Input prefix={<PlusOutlined />} placeholder="Add member — search by name, uid or e-mail…" disabled={busy === "add"} />
        </AutoComplete>
      )}

      {members.length > PAGE && (
        <Input.Search size="small" allowClear placeholder="Filter members" style={{ marginBottom: 8 }}
          value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} />
      )}

      <List
        size="small"
        dataSource={visible}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No members" /> }}
        pagination={filtered.length > PAGE ? {
          current: page, pageSize: PAGE, total: filtered.length, size: "small", showSizeChanger: false, onChange: setPage,
        } : false}
        renderItem={(m) => {
          const r = resolved[m];
          const isGroup = r ? !!groupKind(r) : false;
          const lastRequired = kind.required && members.length === 1;
          return (
            <List.Item
              actions={readOnly ? [] : [
                <Popconfirm key="rm" title="Remove member?" disabled={lastRequired}
                  onConfirm={() => run(m, [removeMemberMod(kind, m)], `Removed ${rdnValue(m)}`)}>
                  <Tooltip title={lastRequired ? `${kind.attr} is required — the last member can't be removed` : "Remove from group"}>
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={lastRequired} loading={busy === m} />
                  </Tooltip>
                </Popconfirm>,
              ]}
            >
              <div style={{ minWidth: 0, cursor: kind.dnValued ? "pointer" : undefined }}
                onClick={() => kind.dnValued && onNavigate(m)}>
                {isGroup ? <TeamOutlined style={{ color: "#722ed1" }} /> : <UserOutlined style={{ color: "#888" }} />}{" "}
                <Text strong={isGroup}>{kind.dnValued ? (r ? label(r) : rdnValue(m)) : m}</Text>
                {kind.dnValued && r === null && <Tag color="red" style={{ marginLeft: 6, fontSize: 10 }}>missing</Tag>}
                {kind.dnValued && (
                  <div><Text type="secondary" style={{ fontSize: 11, wordBreak: "break-all" }}>{m}</Text></div>
                )}
              </div>
            </List.Item>
          );
        }}
      />

      <Modal
        open={!!nested}
        onCancel={() => setNested(null)}
        footer={null}
        title={`Effective members of ${rdnValue(entry.dn)}`}
        width={640}
      >
        {nested && (
          <>
            <Text type="secondary">
              {nested.users.length} members via {nested.groups.length} nested group{nested.groups.length === 1 ? "" : "s"}
              {nested.truncated && " (truncated — very deep or large hierarchy)"}
            </Text>
            {nested.groups.length > 0 && (
              <div style={{ margin: "8px 0" }}>
                {nested.groups.map((g) => (
                  <Tag key={g} icon={<TeamOutlined />} color="purple" style={{ cursor: "pointer", marginBottom: 4 }}
                    onClick={() => { setNested(null); onNavigate(g); }}>{rdnValue(g)}</Tag>
                ))}
              </div>
            )}
            <List size="small" style={{ maxHeight: 400, overflow: "auto" }} dataSource={nested.users}
              renderItem={(u) => (
                <List.Item style={{ cursor: "pointer" }} onClick={() => { setNested(null); onNavigate(u); }}>
                  <div><UserOutlined /> {rdnValue(u)}
                    <div><Text type="secondary" style={{ fontSize: 11 }}>{u}</Text></div></div>
                </List.Item>
              )} />
          </>
        )}
      </Modal>
    </div>
  );
};

// ─── Non-group view: member of ───────────────────────────────────────────────

interface GroupRef { dn: string; hit: LdapEntry | null }

const MemberOfView: React.FC<Props> = ({ entry, baseDn, readOnly, onNavigate, onModify }) => {
  const { message } = AntApp.useApp();
  const uid = attr(entry, "uid")[0];
  const [groups, setGroups] = useState<GroupRef[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const lookup = useLookup(baseDn, groupSearchFilter);

  const load = useCallback(async () => {
    setLoading(true);
    const refs: GroupRef[] = [];
    try {
      const hits = baseDn ? await api.quickSearch(baseDn, membershipFilter(entry.dn, uid), 1000) : [];
      refs.push(...hits.map((h) => ({ dn: h.dn, hit: h })));
    } catch { /* fall back to memberOf only */ }
    // memberOf / isMemberOf may include groups outside the base or not otherwise searchable
    for (const dn of [...attr(entry, "memberOf"), ...attr(entry, "isMemberOf")]) {
      if (!refs.some((r) => sameDn(r.dn, dn))) refs.push({ dn, hit: null });
    }
    refs.sort((a, b) => rdnValue(a.dn).localeCompare(rdnValue(b.dn)));
    setGroups(refs);
    setLoading(false);
  }, [baseDn, entry, uid]);

  useEffect(() => { load(); }, [load]);

  const change = async (groupDn: string, mod: LdapMod, ok: string) => {
    setBusy(groupDn);
    try { await onModify(groupDn, [mod]); message.success(ok); await load(); }
    catch (e) { message.error(String(e)); }
    finally { setBusy(null); }
  };

  const join = (hit: LdapEntry) => {
    const kind = groupKindOf(attr(hit, "objectClass"));
    if (!kind) return;
    const v = memberValue(kind, entry);
    if (!v) { message.error("This entry has no uid (required for posixGroup)"); return; }
    if (groups.some((g) => sameDn(g.dn, hit.dn))) { message.info("Already a member"); return; }
    lookup.setQuery("");
    change(hit.dn, addMemberMod(kind, v), `Added to ${label(hit)}`);
  };

  const leave = (g: GroupRef) => {
    const kind = g.hit && groupKindOf(attr(g.hit, "objectClass"));
    if (!kind) return;
    const v = memberValue(kind, entry);
    if (v) change(g.dn, removeMemberMod(kind, v), `Removed from ${rdnValue(g.dn)}`);
  };

  return (
    <div style={{ padding: 12 }}>
      <Space style={{ marginBottom: 8 }}>
        <Text type="secondary">Member of {groups.length} group{groups.length === 1 ? "" : "s"}</Text>
        <Button size="small" type="text" icon={<ReloadOutlined />} onClick={load} loading={loading} />
      </Space>
      {!readOnly && (
        <AutoComplete
          style={{ width: "100%", marginBottom: 8 }}
          value={lookup.query}
          onSearch={lookup.setQuery}
          onChange={lookup.setQuery}
          onSelect={(dn: string) => { const h = lookup.hits.find((x) => x.dn === dn); if (h) join(h); }}
          notFoundContent={lookup.loading ? <Spin size="small" /> : lookup.query.trim().length >= 2 ? "No groups found" : null}
          options={lookup.hits.map((h) => ({
            value: h.dn,
            label: <div><TeamOutlined /> {label(h)}<div><Text type="secondary" style={{ fontSize: 11 }}>{h.dn}</Text></div></div>,
          }))}
        >
          <Input prefix={<PlusOutlined />} placeholder="Add to group — search by group name…" />
        </AutoComplete>
      )}
      <List
        size="small"
        loading={loading}
        dataSource={groups}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Not a member of any group" /> }}
        renderItem={(g) => (
          <List.Item
            actions={readOnly ? [] : [
              <Popconfirm key="rm" title="Remove from group?" disabled={!g.hit} onConfirm={() => leave(g)}>
                <Tooltip title={g.hit ? "Remove from group" : "Group not found under the base DN — open it to edit"}>
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={!g.hit} loading={busy === g.dn} />
                </Tooltip>
              </Popconfirm>,
            ]}
          >
            <div style={{ cursor: "pointer", minWidth: 0 }} onClick={() => onNavigate(g.dn)}>
              <TeamOutlined style={{ color: "#722ed1" }} /> <Text strong>{g.hit ? label(g.hit) : rdnValue(g.dn)}</Text>
              <div><Text type="secondary" style={{ fontSize: 11, wordBreak: "break-all" }}>{g.dn}</Text></div>
            </div>
          </List.Item>
        )}
      />
    </div>
  );
};

const GroupPanel: React.FC<Props> = (props) =>
  groupKind(props.entry) ? <MembersView {...props} /> : <MemberOfView {...props} />;

export default GroupPanel;
