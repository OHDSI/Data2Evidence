import React, { FC, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Menu, NavUser, type MenuItem } from "ui-react";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import KeyIcon from "@mui/icons-material/Key";
import LogoutIcon from "@mui/icons-material/Logout";
import { ATLAS_ACCOUNT_URL, ATLAS_API_KEYS_URL, config } from "../../../config";
import { getOidcTokenPayload } from "../../../containers/auth/oidc/oidc";
import { AccessTokenPayload } from "../../../types";
import { useTranslation } from "../../../contexts";
import { useMe } from "../../../hooks";

// Atlas labels its user menu with WebAPI's user name, which WebAPI takes from this claim.
export const payloadDisplayName = (payload: AccessTokenPayload | undefined): string | undefined =>
  typeof payload?.name === "string" && payload.name ? payload.name : undefined;

export const AccountMenu: FC = () => {
  const { getText, i18nKeys } = useTranslation();
  const navigate = useNavigate();
  const [username] = useMe();
  const [displayName, setDisplayName] = useState<string>();

  useEffect(() => {
    getOidcTokenPayload()
      .then((payload) => setDisplayName(payloadDisplayName(payload)))
      .catch(() => setDisplayName(undefined));
  }, []);

  const items = useMemo<MenuItem[]>(
    () => [
      { value: "account", label: getText(i18nKeys.ACCOUNT_MENU__MY_ACCOUNT), icon: <AccountCircleIcon /> },
      { value: "api-keys", label: getText(i18nKeys.ACCOUNT_MENU__API_KEYS), icon: <KeyIcon /> },
      { value: "divider", label: "", divider: true },
      { value: "logout", label: getText(i18nKeys.ACCOUNT_MENU__SIGN_OUT), icon: <LogoutIcon /> },
    ],
    [getText, i18nKeys]
  );

  const handleSelect = useCallback(
    (value: string) => {
      if (value === "account") {
        window.location.href = `${window.location.origin}${ATLAS_ACCOUNT_URL}`;
      } else if (value === "api-keys") {
        window.location.href = `${window.location.origin}${ATLAS_API_KEYS_URL}`;
      } else if (value === "logout") {
        navigate(config.ROUTES.logout);
      }
    },
    [navigate]
  );

  return (
    <Menu
      items={items}
      width="max-content"
      minWidth={227}
      onSelect={handleSelect}
      activator={({ open, isOpen }) => <NavUser name={displayName ?? username ?? ""} open={isOpen} onClick={open} />}
    />
  );
};
