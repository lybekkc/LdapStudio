import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { App as AntApp, ConfigProvider, theme } from "antd";
import enUS from "antd/locale/en_US";
import nbNO from "antd/locale/nb_NO";
import App from "./App";
import { useAppStore } from "./store/appStore";
import { useLang } from "./i18n/useT";
import "./index.css";

// Load persisted profiles from disk before first render
useAppStore.getState().initApp();

const Root: React.FC = () => {
  const lang = useLang();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return (
    <ConfigProvider
      locale={lang === "nb" ? nbNO : enUS}
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
          colorPrimary: "#1677ff",
          borderRadius: 6,
        },
      }}
    >
      <AntApp>
        <App />
      </AntApp>
    </ConfigProvider>
  );
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
