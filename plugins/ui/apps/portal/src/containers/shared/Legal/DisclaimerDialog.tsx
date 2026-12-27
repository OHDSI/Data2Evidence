import React, { FC, useState, useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { Button, Dialog, Spinner } from "ui-react";
import { api } from "../../../axios/api";
import { ConfigTypes } from "../../../constant";
import { useDisclaimer, useTranslation } from "../../../contexts";
import { config } from "../../../config";
import { i18nKeys } from "../../../contexts/app-context/states";
import { LogResponseType } from "../../../constant";
import { setDisclaimerAccepted as saveDisclaimerToStorage } from "../../../utils/disclaimerStorage";
import env from "../../../env";
import "./DisclaimerDialog.scss";

const logUserResponse = async (logResponse: LogResponseType): Promise<void> => {
  if (typeof env.REACT_APP_LOG_DISCLAIMER === "string" && env.REACT_APP_LOG_DISCLAIMER.toLowerCase() === "true") {
    try {
      await api.systemPortal.logAuditResponse(logResponse);
    } catch {
      // Disclaimer auditing must not block a user's decision.
    }
  }
};

export const DisclaimerDialog: FC = () => {
  const navigate = useNavigate();
  const { disclaimer, setIsDisclaimerAccepted } = useDisclaimer();
  const { getText } = useTranslation();
  const [configs, setConfigs] = useState<{ [key: string]: string }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ title: string; message: string }>();

  const shouldOpen = disclaimer.shouldDisplay === true && !disclaimer.isDisclaimerAccepted;

  const handleAccept = useCallback(async () => {
    setError(undefined);
    setIsDisclaimerAccepted(true);
    // Persist acceptance to localStorage (only store when accepted)
    saveDisclaimerToStorage(true);
    void logUserResponse(LogResponseType.ACCEPTED);
  }, [setIsDisclaimerAccepted]);

  const handleReject = useCallback(() => {
    void logUserResponse(LogResponseType.DECLINED);
    navigate(config.ROUTES.logout);
  }, [navigate]);

  const fetchConfigs = useCallback(async () => {
    try {
      setLoading(true);
      const configs = await api.systemPortal.getConfigsByTypes([ConfigTypes.DISCLAIMER]);
      setConfigs({ ...configs });
    } catch (error: any) {
      console.error("err", error);
      setError({
        title: getText(i18nKeys.DISCLAIMER_DIALOG_DIALOG__ERROR),
        message: error?.data?.message || getText(i18nKeys.DISCLAIMER_DIALOG_DIALOG__DESCRIPTION),
      });
    } finally {
      setLoading(false);
    }
  }, [getText]);

  useEffect(() => {
    if (!shouldOpen) {
      return;
    }
    fetchConfigs();
  }, [shouldOpen, fetchConfigs]);

  return (
    <Dialog
      open={shouldOpen}
      title={getText(i18nKeys.DISCLAIMER_DIALOG__TITLE)}
      className="license-agreement-dialog"
      size="l"
      showClose={false}
      closeOnEscape={false}
      banner={error && { severity: "error", title: error.title, message: error.message }}
      actions={
        <>
          <Button variant="ghost" onClick={handleReject}>
            {getText(i18nKeys.DISCLAIMER_DIALOG__REJECT)}
          </Button>
          <Button onClick={handleAccept}>{getText(i18nKeys.DISCLAIMER_DIALOG__ACCEPT)}</Button>
        </>
      }
    >
      <div className="license-agreement-dialog__content" tabIndex={0}>
        {loading ? <Spinner /> : <ReactMarkdown>{configs[ConfigTypes.DISCLAIMER]}</ReactMarkdown>}
      </div>
    </Dialog>
  );
};
