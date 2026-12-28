import React, { FC, useCallback, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { IPlugin, NavLink, Plugins } from "../../types";
import MenuTab from "./MenuTab/MenuTab";
import PublicStudyOverviewNav from "./PublicStudyOverviewNav/PublicStudyOverviewNav";
import MenuNav, { MenuType } from "./MenuNav/MenuNav";
import { isAuthenticated } from "../../containers/auth";
import { AccountMenu } from "./AccountMenu/AccountMenu";
import { SelectDataset, SelectPublicDataset } from "./SelectDataset/SelectDataset";
import { SelectRelease } from "./SelectRelease/SelectRelease";
import { config } from "../../config";
import { useActiveDataset, useUser, useTranslation } from "../../contexts";
import env from "../../env";
import "./Header.scss";

interface HeaderProps {
  nav?: NavLink[];
  portalType: string;
  plugins?: IPlugin;
  systemAdminPlugins?: Plugins[];
  etlPlugins?: Plugins[];
}

export const Header: FC<HeaderProps> = ({ nav, portalType, plugins, systemAdminPlugins, etlPlugins }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useUser();
  const { getText, i18nKeys } = useTranslation();
  const isAuth = isAuthenticated();
  const { activeDataset } = useActiveDataset();

  const subPath = useMemo(
    () =>
      portalType === "public"
        ? config.ROUTES.public
        : portalType === "researcher"
        ? config.ROUTES.researcher
        : portalType === "systemadmin"
        ? config.ROUTES.systemadmin
        : portalType === "etl"
        ? config.ROUTES.etl
        : "",
    [portalType]
  );

  const getClassNames = useCallback(
    (link: NavLink): string => {
      return `${subPath}/${link.path}` === location.pathname ||
        link.subpaths?.includes(location.pathname) ||
        link.submenu?.some((path) => path.path === location.pathname)
        ? "header__menu-item--active"
        : "";
    },
    [location.pathname, subPath]
  );

  const handleLogoClick = useCallback(() => {
    navigate({ pathname: subPath, search: portalType === "etl" ? location.search : "" });
  }, [navigate, subPath, portalType, location.search]);

  const renderAdminMenu = () => {
    const plugins = systemAdminPlugins ?? [];
    const items = plugins.map((plugin) => (
      <MenuNav type={MenuType.Plugin} plugin={plugin} isSysAdmin={true} key={plugin.name} />
    ));

    if (user?.canAccessEtlPortal) {
      // Preserve the former ETL plugin's position even though it now opens a separate portal.
      const setupIndex = plugins.findIndex((plugin) => plugin.route === "setup");
      items.splice(setupIndex < 0 ? items.length : setupIndex, 0,
        <li key="etl" className="header__menu-overview">
          <a className="overview-title" href="/etl/flow?source=admin">
            {getText(i18nKeys.UI_PLUGIN_ETL)}
          </a>
        </li>
      );
    }
    return items;
  };

  return (
    <header className="portal__header" data-testid="header">
      <div className="header__logo-group">
        <img
          alt="Data2Evidence"
          className="logo"
          src={`${env.PUBLIC_URL}/assets/d2e-data2evidence.png`}
          onClick={handleLogoClick}
        />
      </div>

      <div className="header__menu-group">
        <ul data-testid="nav">
          {portalType === "public" && (
            <>
              <li className="active-dataset-container">
                <SelectPublicDataset />
              </li>
              <PublicStudyOverviewNav />
            </>
          )}

          {isAuth && portalType === "researcher" && (
            <>
              <li className="active-dataset-container">
                <SelectDataset />
                <SelectRelease />
              </li>
              {activeDataset?.id && <MenuNav type={MenuType.Dataset} />}
              {plugins?.researcher.map((plugin) => (
                <MenuNav type={MenuType.Plugin} plugin={plugin} key={plugin.name} />
              ))}
            </>
          )}

          {isAuth && portalType === "systemadmin" && renderAdminMenu()}

          {isAuth && portalType === "etl" && user?.canAccessSystemAdminPortal && (
            <li className="header__menu-overview">
              <a className="overview-title" href="/d2e/portal/systemadmin">{getText(i18nKeys.USER_OVERVIEW__ADMIN)}</a>
            </li>
          )}

          {isAuth &&
            portalType === "etl" &&
            etlPlugins?.map((plugin) => (
              <MenuNav type={MenuType.Plugin} plugin={plugin} isEtl={true} key={plugin.name} />
            ))}

          {nav &&
            nav.map((link: NavLink, index: number) => {
              // The public portal has no Account tab; its last nav item (Login) takes over the
              // right-most slot so the header does not end with an empty right half.
              const className = `${getClassNames(link)}${
                portalType === "public" && index === nav.length - 1 ? " header__menu-item--pin-right" : ""
              }`.trim();

              if (link.submenu) {
                // Navigation with onhover submenu
                if (link.submenu?.length !== 0) {
                  return <MenuTab key={link.id} link={link} className={className} />;
                }
              } else {
                // Clickable navigation. The behavior depends on the path value
                return (
                  <li key={link.id} className={className}>
                    {link.path.indexOf("http://") === 0 || link.path.indexOf("https://") === 0 ? (
                      <a href={link.path} target="_blank" rel="noopener noreferrer" data-text={link.title}>
                        {link.title}
                      </a>
                    ) : (
                      <Link to={link.path} data-text={link.title}>
                        {link.title}
                      </Link>
                    )}
                  </li>
                );
              }
              return "";
            })}

          {portalType !== "public" && (
            <li className="header__menu-item--pin-right header__account">
              <AccountMenu />
            </li>
          )}
        </ul>
      </div>
    </header>
  );
};
