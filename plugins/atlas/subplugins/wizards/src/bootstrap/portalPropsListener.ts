import type { usePortalPropsStore } from "../stores/portalProps";
import { isWizardPropsChangeForApp } from "../utils/portalProps";

type PortalPropsStore = ReturnType<typeof usePortalPropsStore>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export function installPortalPropsListener(store: PortalPropsStore): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (!isObject(detail)) {
      return;
    }
    const { appId, ...newProps } = detail;
    if (isWizardPropsChangeForApp(appId, store.props.appId)) {
      store.applyCustomProps(newProps);
    }
  };

  window.addEventListener("custom-props-changed", handler);
  return () => window.removeEventListener("custom-props-changed", handler);
}
