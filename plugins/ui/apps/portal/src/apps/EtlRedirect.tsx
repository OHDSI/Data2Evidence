import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Loader } from "@portal/components";
import { etlTarget } from "../utils/etlTarget";

export function EtlRedirect() {
  const location = useLocation();
  useEffect(() => {
    window.location.replace(etlTarget(location));
  }, [location]);
  return <Loader />;
}
