import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { usePortalPropsStore } from "../portalProps";

describe("stores/portalProps", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("custom props override host props", () => {
    const store = usePortalPropsStore();
    store.applyProps({ datasetId: "a", isAtlas: true });

    store.applyCustomProps({ datasetId: "b" });

    expect(store.props.datasetId).toBe("b");
    expect(store.props.isAtlas).toBe(true);
  });

  it("keeps host values for keys the event did not send", () => {
    const store = usePortalPropsStore();
    const getToken = async () => "token";
    store.applyProps({ getToken });

    store.applyCustomProps({ datasetId: "b" });

    expect(store.props.getToken).toBe(getToken);
  });

  it("keeps custom props on top when the host updates", () => {
    const store = usePortalPropsStore();
    store.applyCustomProps({ datasetId: "b" });

    store.applyProps({ datasetId: "c" });

    expect(store.props.datasetId).toBe("b");
  });

  it("replaces the previous custom props on the next event", () => {
    const store = usePortalPropsStore();
    store.applyProps({ locale: "en" });
    store.applyCustomProps({ datasetId: "b", locale: "de" });

    store.applyCustomProps({ datasetId: "c" });

    expect(store.props.datasetId).toBe("c");
    expect(store.props.locale).toBe("en");
  });
});
