import React, { FC, useEffect } from "react";
import { Loader } from "@portal/components";
import { ATLAS_ACCOUNT_URL } from "../../../config";

// The account page lives in Atlas, outside the portal basename, so it needs a full-page replace.
export const AtlasAccountRedirect: FC = () => {
  useEffect(() => {
    window.location.replace(`${window.location.origin}${ATLAS_ACCOUNT_URL}`);
  }, []);
  return <Loader />;
};
