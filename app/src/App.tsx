import React, { Suspense, lazy, useEffect, useState } from "react";
import { Layout, Spin, Splitter } from "antd";
import Toolbar from "./components/Toolbar";
import ConnectionDialog from "./components/ConnectionDialog";
import DitTree from "./components/DitTree";
import EntryDetails from "./components/EntryDetails";
import SearchView from "./components/SearchView";
import LogPanel from "./components/LogPanel";
import UpdateChecker from "./components/UpdateChecker";
import CommandPalette from "./components/CommandPalette";
import { useAppStore } from "./store/appStore";
import { useKeyboardShortcuts } from "./utils/useKeyboardShortcuts";

const SchemaBrowser = lazy(() => import("./components/SchemaBrowser"));
const CompareSchemaView = lazy(() => import("./components/CompareSchemaView"));

const { Content } = Layout;

const Loading = () => <Spin style={{ margin: 48 }} />;

const App: React.FC = () => {
  const { activeTab, browserSplitSize, setBrowserSplitSize } = useAppStore();
  useKeyboardShortcuts();
  // Heavy tabs are loaded on first visit and kept mounted afterwards.
  const [visited, setVisited] = useState<Set<string>>(() => new Set([activeTab]));
  useEffect(() => {
    setVisited(v => (v.has(activeTab) ? v : new Set(v).add(activeTab)));
  }, [activeTab]);

  return (
    <Layout style={{ height: "100vh", overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <Toolbar />

      <Layout style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>

        <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>

          <Content
            style={{ display: activeTab === "schema" ? "flex" : "none",
                     flex: 1, overflow: "auto", background: "#fff", flexDirection: "column" }}
          >
            {visited.has("schema") && <Suspense fallback={<Loading />}><SchemaBrowser /></Suspense>}
          </Content>

          <Content
            style={{ display: activeTab === "search" ? "flex" : "none",
                     flex: 1, overflow: "hidden", background: "#fff", flexDirection: "column" }}
          >
            <SearchView />
          </Content>

          <Content
            style={{ display: activeTab === "compare" ? "flex" : "none",
                     flex: 1, overflow: "hidden", background: "#fff", flexDirection: "column" }}
          >
            {visited.has("compare") && <Suspense fallback={<Loading />}><CompareSchemaView /></Suspense>}
          </Content>

          {/* Browser: resizable left/right split */}
          <Splitter
            style={{ display: activeTab === "browser" ? "flex" : "none",
                     flex: 1, background: "#fff" }}
            onResizeEnd={(sizes) => setBrowserSplitSize(sizes[0])}
          >
            <Splitter.Panel
              defaultSize={browserSplitSize}
              min={180}
              max="60%"
              style={{ overflow: "auto", borderRight: "1px solid #f0f0f0" }}
            >
              <DitTree />
            </Splitter.Panel>
            <Splitter.Panel style={{ overflow: "auto" }}>
              <EntryDetails />
            </Splitter.Panel>
          </Splitter>

        </div>

        <LogPanel />

      </Layout>

      <ConnectionDialog />
      <CommandPalette />
      <UpdateChecker />
    </Layout>
  );
};

export default App;
