import type { Pinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePortalPropsStore } from "../stores/portalProps";

type Props = Record<string, unknown> & { name: string };

const pinias = new Map<string, Pinia>();

vi.mock("single-spa-vue", () => ({
  default: (opts: { handleInstance: (app: unknown, props: Props) => void }) => ({
    bootstrap: async () => undefined,
    mount: async (props: Props) => {
      const app = {
        config: {},
        use: (plugin: unknown) => {
          if (plugin && typeof plugin === "object" && "_s" in plugin) pinias.set(props.name, plugin as Pinia);
        },
      };
      opts.handleInstance(app, props);
    },
    unmount: async () => undefined,
  }),
}));
vi.mock("vuetify", () => ({ createVuetify: () => ({}) }));
vi.mock("@ohdsi/atlas-ui", () => ({ buildVuetifyOptions: () => ({}) }));
vi.mock("@ohdsi/atlas-ui/style.css", () => ({}));
vi.mock("../App.vue", () => ({ default: {} }));

const { mount, update, unmount } = await import("../lifecycles");

const datasetOf = (name: string) => usePortalPropsStore(pinias.get(name)!).props.datasetId;
const sendCustomProps = (detail: Record<string, unknown>) =>
  window.dispatchEvent(new CustomEvent("custom-props-changed", { detail }));

describe("Wizard parcel lifecycles", () => {
  beforeEach(async () => {
    pinias.clear();
    await mount({ name: "A", appId: "app-a", datasetId: "ds-a" } as never);
    await mount({ name: "B", appId: "app-b", datasetId: "ds-b" } as never);
  });

  it("applies an update to the parcel it names only", async () => {
    await update({ name: "A", datasetId: "ds-a2" } as never);

    expect(datasetOf("A")).toBe("ds-a2");
    expect(datasetOf("B")).toBe("ds-b");

    await unmount({ name: "A" } as never);
    await unmount({ name: "B" } as never);
  });

  it("stops only the unmounted parcel's props listener", async () => {
    await unmount({ name: "A" } as never);

    sendCustomProps({ appId: "app-b", datasetId: "ds-b2" });
    sendCustomProps({ appId: "app-a", datasetId: "ds-a2" });

    expect(datasetOf("B")).toBe("ds-b2");
    expect(datasetOf("A")).toBe("ds-a");

    await unmount({ name: "B" } as never);
  });
});
