import React, { useCallback, useEffect, useRef, useState } from "react";
import { Tree } from "antd";
import type { TreeDataNode as DataNode } from "antd";
import { useAppStore } from "../../store/appStore";

// ─── Mini DIT browser used inside the popover ────────────────────────────────

export interface MiniTreeProps {
  onSelect: (dn: string) => void;
}

export const MiniDitTree: React.FC<MiniTreeProps> = ({ onSelect }) => {
  const { serverInfo, loadChildren } = useAppStore();
  const [treeData, setTreeData] = useState<DataNode[]>([]);
  const loadedKeys = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!serverInfo?.activeBaseDn) return;
    const root: DataNode = {
      key: serverInfo.activeBaseDn,
      title: serverInfo.activeBaseDn,
      isLeaf: false,
    };
    setTreeData([root]);
  }, [serverInfo]);

  const onLoadData = useCallback(async (node: DataNode) => {
    const dn = node.key as string;
    if (loadedKeys.current.has(dn)) return;
    const page = await loadChildren(dn);
    const childNodes: DataNode[] = page.nodes.map((c) => ({
      key:    c.dn,
      title:  c.rdn,
      isLeaf: !c.hasChildren,
    }));
    if (page.hasMore) childNodes.push({ key: `__more__${dn}`, title: "📥 Last flere...", isLeaf: true });
    setTreeData((prev) => updateTree(prev, dn, childNodes));
    loadedKeys.current.add(dn);
  }, [loadChildren]);

  return (
    <Tree
      loadData={onLoadData}
      treeData={treeData}
      onSelect={(keys) => {
        const dn = keys[0] as string | undefined;
        if (dn) onSelect(dn);
      }}
      style={{ minWidth: 300, maxHeight: 360, overflowY: "auto" }}
      blockNode
    />
  );
};

export function updateTree(list: DataNode[], key: string, children: DataNode[]): DataNode[] {
  return list.map((n) => {
    if (n.key === key) return { ...n, children };
    if (n.children) return { ...n, children: updateTree(n.children, key, children) };
    return n;
  });
}
