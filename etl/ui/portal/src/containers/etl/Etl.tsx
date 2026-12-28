import React, { FC, useEffect, useMemo } from "react";
import { Routes, Route, useLocation, Navigate } from "react-router-dom";
import { ErrorBoundary } from "@portal/components";
import { Header } from "../../components";
import { IPluginItem } from "../../types";
import manifest from "../../../../../package.json";
import { PortalSingleSpaPluginRenderer } from "../../plugins/core/PortalSingleSpaPluginRenderer";
import { initializeImportMap } from "../../singleSpa";
import { AtlasAccountRedirect } from "../shared/AtlasAccountRedirect/AtlasAccountRedirect";
import { FeedbackToast } from "../shared/FeedbackToast/FeedbackToast";
import { NotFoundRedirect } from "../shared/NotFound/NotFoundRedirect";
import env from "../../env";
import "./Etl.scss";

const plugins = manifest.trex.ui.uiplugins;
const CURRENT_SYSTEM = env.REACT_APP_CURRENT_SYSTEM;

const ROUTES = {
  account: "account",
  logout: "/logout",
};

export const Etl: FC = () => {
  const location = useLocation();

  const singleSpaApps = useMemo<IPluginItem[]>(() => {
    const fromAdmin = new URLSearchParams(location.search).get("source") === "admin";
    return plugins.etl.map(item => item.route === "flow" ? {
      ...item, data: { dnBaseUrl: window.location.origin + "/", mappingSuggestion: !fromAdmin }
    } : item) as IPluginItem[];
  }, [location.search]);
  const singleSpaAppRoutes = singleSpaApps.map(item => item.route);

  useEffect(() => {
    initializeImportMap(singleSpaApps);
  }, [singleSpaApps]);

  return (
    <div className="etl__container">
      <Header portalType="etl" etlPlugins={singleSpaApps.filter(item => item.visible)} />
      <main>
        <FeedbackToast />
        {singleSpaApps.map((item: IPluginItem) => {
          const isActiveRoute = location.pathname === `/etl/${item.route}` || location.pathname.startsWith(`/etl/${item.route}/`);
          return (
            <div
              key={item.route}
              style={{
                display: isActiveRoute ? "block" : "none",
                width: "100%",
                height: "100%",
              }}
            >
              <ErrorBoundary name={item.name}>
                <PortalSingleSpaPluginRenderer
                  path={item.pluginPath}
                  route={item.route}
                  type={item.type}
                  system={CURRENT_SYSTEM}
                  data={item?.data}
                  basePath="etl"
                  autoMount={item.autoMount}
                />
              </ErrorBoundary>
            </div>
          );
        })}
        <Routes>
          <Route path="/">
            <Route index element={<Navigate to={{ pathname: "flow", search: location.search, hash: location.hash }} replace />} />
            <Route path={ROUTES.account} element={<AtlasAccountRedirect />} />
            <Route path="*" element={<NotFoundRedirect section="etl" appRoutes={singleSpaAppRoutes} />} />
          </Route>
        </Routes>
      </main>
    </div>
  );
};

export default Etl;
