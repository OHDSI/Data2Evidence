import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { usePortalPropsStore } from "../../stores/portalProps";
import { installPortalPropsListener } from "../portalPropsListener";

const sendPropsChange = (detail?: unknown) => window.dispatchEvent(new CustomEvent("custom-props-changed", { detail }));

describe("installPortalPropsListener", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("applies an event for this app", () => {
    const store = usePortalPropsStore();
    const stop = installPortalPropsListener(store);

    sendPropsChange({ appId: "wizards", datasetId: "b" });

    expect(store.props.datasetId).toBe("b");
    stop();
  });

  it("ignores an event for another app", () => {
    const store = usePortalPropsStore();
    store.applyProps({ appId: "wizards-1", datasetId: "a" });
    const stop = installPortalPropsListener(store);

    sendPropsChange({ appId: "other-app", datasetId: "b" });

    expect(store.props.datasetId).toBe("a");
    stop();
  });

  it("ignores an event without detail", () => {
    const store = usePortalPropsStore();
    store.applyProps({ datasetId: "a" });
    const stop = installPortalPropsListener(store);

    sendPropsChange();

    expect(store.props.datasetId).toBe("a");
    stop();
  });

  it("stops listening after the stop function is called", () => {
    const store = usePortalPropsStore();
    const stop = installPortalPropsListener(store);

    stop();
    sendPropsChange({ appId: "wizards", datasetId: "b" });

    expect(store.props.datasetId).toBeUndefined();
  });
});
