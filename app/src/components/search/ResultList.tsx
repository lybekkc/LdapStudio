import React, { useEffect, useRef, useState } from "react";
import VirtualList from "rc-virtual-list";
import { Spin } from "antd";
import type { LdapEntry } from "../../types";
import { ResultItem } from "./ResultItem";

interface Props {
  entries: LdapEntry[];
  activeDn: string | null;
  showOc: boolean;
  selectMode: boolean;
  checked: Set<string>;
  hasMore: boolean;
  loading: boolean;
  onSelect: (dn: string) => void;
  onCheck: (idx: number, value: boolean, shift: boolean) => void;
  onLoadMore: () => void;
}

/** Virtualized search result list; loads the next page when scrolled near the end. */
export const ResultList: React.FC<Props> = ({
  entries, activeDn, showOc, selectMode, checked, hasMore, loading, onSelect, onCheck, onLoadMore,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    setHeight(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const handleScroll = (e: React.UIEvent<HTMLElement>) => {
    const t = e.currentTarget;
    if (hasMore && !loading && t.scrollHeight - t.scrollTop - t.clientHeight < 300) onLoadMore();
  };

  return (
    <div ref={ref} style={{ flex: 1, minHeight: 0, position: "relative" }}>
      {height > 0 && (
        <VirtualList
          data={entries}
          height={height}
          itemHeight={44}
          itemKey="dn"
          onScroll={handleScroll}
        >
          {(entry, idx) => (
            <ResultItem
              entry={entry}
              selected={activeDn === entry.dn}
              showOc={showOc}
              onClick={() => onSelect(entry.dn)}
              checked={selectMode ? checked.has(entry.dn) : undefined}
              onCheck={(v, shift) => onCheck(idx, v, shift)}
            />
          )}
        </VirtualList>
      )}
      {loading && (
        <div style={{ position: "absolute", bottom: 8, left: 0, right: 0, textAlign: "center" }}>
          <Spin size="small" />
        </div>
      )}
    </div>
  );
};
