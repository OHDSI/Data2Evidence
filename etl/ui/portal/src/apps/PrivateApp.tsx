import { useCallback, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { Loader } from "@portal/components";
import { LoginSilent } from "../containers/auth/LoginSilent";
import { Logout } from "../containers/auth/Logout";
import Etl from "../containers/etl/Etl";
import { DisclaimerDialog } from "../containers/shared/Legal/DisclaimerDialog";
import NoAccess from "../containers/shared/NoAccess/NoAccess";
import { NotFound } from "../containers/shared/NotFound/NotFound";
import { useUser } from "../contexts";

export function PrivateApp() {
  const { user } = useUser();
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <div className="App">
      <LoginSilent onReady={onReady} />
      {!ready ? <Loader /> : (
        <>
          <DisclaimerDialog />
          <Routes>
            <Route path="/etl/*" element={user.canAccessEtlPortal ? <Etl /> : <NoAccess redirectAuthorized={false} />} />
            <Route path="/no-access" element={<NoAccess redirectAuthorized={false} />} />
            <Route path="/logout" element={<Logout />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </>
      )}
    </div>
  );
}
