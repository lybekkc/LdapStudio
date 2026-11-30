import React from "react";
import { Modal, Table, Tag, Typography } from "antd";
import { useT } from "../i18n/useT";
import type { MessageKey } from "../i18n";

const { Text } = Typography;

interface Props {
  open: boolean;
  onClose: () => void;
}

const isMac = navigator.platform.toUpperCase().includes("MAC");
const mod = isMac ? "⌘" : "Ctrl";

type Cat = "Navigation" | "Browser" | "General" | "History" | "Entry";
const shortcuts: { category: Cat; key: string; action: MessageKey }[] = [
  { category: "Navigation", key: `${mod}+1`,       action: "shortcuts.tabBrowser" },
  { category: "Navigation", key: `${mod}+2`,       action: "shortcuts.tabSearch" },
  { category: "Navigation", key: `${mod}+3`,       action: "shortcuts.tabSchema" },
  { category: "Browser",    key: `F5`,             action: "shortcuts.refresh" },
  { category: "General",    key: `${mod}+K`,       action: "shortcuts.palette" },
  { category: "General",    key: `${mod}+Shift+N`, action: "shortcuts.newWindow" },
  { category: "General",    key: `F1`,             action: "shortcuts.help" },
  { category: "General",    key: `?`,              action: "shortcuts.shortcuts" },
  { category: "History",    key: `${mod}+Z`,       action: "shortcuts.undo" },
  { category: "History",    key: `${mod}+H`,       action: "shortcuts.history" },
  { category: "Entry",      key: `${mod}+E`,       action: "shortcuts.edit" },
  { category: "Entry",      key: `${mod}+S`,       action: "shortcuts.save" },
  { category: "Entry",      key: `${mod}+N`,       action: "shortcuts.newEntry" },
  { category: "Entry",      key: `${mod}+C`,       action: "shortcuts.copy" },
  { category: "Entry",      key: `${mod}+V`,       action: "shortcuts.paste" },
  { category: "Entry",      key: `Escape`,         action: "shortcuts.cancelEdit" },
];

const CATEGORY_KEYS: Record<Cat, MessageKey> = {
  Navigation: "shortcuts.catNavigation",
  Browser:    "shortcuts.catBrowser",
  General:    "shortcuts.catGeneral",
  History:    "shortcuts.catHistory",
  Entry:      "shortcuts.catEntry",
};

const CATEGORY_COLORS: Record<string, string> = {
  Navigation: "blue",
  Browser:    "cyan",
  General:    "green",
  History:    "purple",
  Entry:      "orange",
};

const ShortcutsModal: React.FC<Props> = ({ open, onClose }) => {
  const t = useT();
  return (
  <Modal
    open={open}
    title={t("shortcuts.title")}
    onCancel={onClose}
    footer={null}
    width={500}
  >
    <Table
      dataSource={shortcuts}
      rowKey="key"
      size="small"
      pagination={false}
      columns={[
        {
          title: t("shortcuts.category"),
          dataIndex: "category",
          width: 110,
          render: (c: Cat) => <Tag color={CATEGORY_COLORS[c] ?? "default"}>{t(CATEGORY_KEYS[c])}</Tag>,
        },
        {
          title: t("shortcuts.shortcut"),
          dataIndex: "key",
          width: 140,
          render: (k: string) => (
            <Text code style={{ fontSize: 12 }}>{k}</Text>
          ),
        },
        {
          title: t("shortcuts.action"),
          dataIndex: "action",
          render: (a: MessageKey) => <Text style={{ fontSize: 12 }}>{t(a)}</Text>,
        },
      ]}
    />
  </Modal>
  );
};

export default ShortcutsModal;
