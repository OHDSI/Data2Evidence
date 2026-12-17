import { createApp, h, type App as VueApp } from "vue";
import singleSpaVue from "single-spa-vue";
import { createVuetify } from "vuetify";
import { keepMountPropsOnUpdate } from "./utils/parcelLifecycles";
import { type PortalProps } from "./types/portal";
import { normalizeWizardPortalProps } from "./utils/portalProps";
import { createPinia, type Pinia } from "pinia";
import { usePortalPropsStore } from "./stores/portalProps";
import { installPortalPropsListener } from "./bootstrap/portalPropsListener";
import { buildVuetifyOptions } from "@ohdsi/atlas-ui";
import "@ohdsi/atlas-ui/style.css";
import "@d2e/ui/tokens.css";
import "./global.css";
import App from "./App.vue";
import WizardsErrorBoundary from "./components/WizardsErrorBoundary.vue";

type MountProps = PortalProps & {
  name: string;
  domElement?: HTMLElement;
  containerId?: string;
};

/**
 * Each mounted parcel has its own Pinia and props listener, kept by its single-spa
 * `name`, as keepMountPropsOnUpdate keeps its props: an update or unmount of one
 * parcel must not reach another parcel's store or listener.
 */
type ParcelState = { pinia: Pinia; stopPropsListener: () => void };
const parcels = new Map<string | undefined, ParcelState>();

function resolveContainer(props: MountProps): HTMLElement | undefined {
  if (props?.domElement) {
    return props.domElement;
  }

  const containerId = props?.containerId;
  if (containerId) {
    const container = document.getElementById(containerId);
    if (container) {
      return container;
    }
    console.warn("[Wizards] Container element not found in DOM:", containerId);
  }

  console.warn("[Wizards] No containerId provided, using single-spa default");
  return undefined;
}

const vueLifecycles = singleSpaVue({
  createApp,
  appOptions: async (props: MountProps) => ({
    el: resolveContainer(props),
    // The boundary shows the "Wizards Error" panel for an error outside a step, as React's did.
    render() {
      return h(WizardsErrorBoundary, null, { default: () => h(App) });
    },
  }),
  handleInstance: (app: VueApp, props: object) => {
    const mountProps = props as MountProps;
    const pinia = createPinia();
    app.use(pinia);
    app.use(createVuetify({ ...buildVuetifyOptions(), theme: false }));
    const portalPropsStore = usePortalPropsStore(pinia);
    portalPropsStore.applyProps(normalizeWizardPortalProps(mountProps));
    parcels.get(mountProps.name)?.stopPropsListener();
    parcels.set(mountProps.name, { pinia, stopPropsListener: installPortalPropsListener(portalPropsStore) });
    app.config.errorHandler = (err, _instance, info) => {
      console.error("[Wizards] Uncaught error:", err, info);
    };
  },
});

export const { bootstrap, mount, unmount, update } = keepMountPropsOnUpdate<MountProps>({
  bootstrap: vueLifecycles.bootstrap,
  mount: vueLifecycles.mount,
  update: async (props) => {
    const parcel = parcels.get(props.name);
    if (parcel) usePortalPropsStore(parcel.pinia).applyProps(normalizeWizardPortalProps(props));
  },
  unmount: async (props) => {
    const result = await vueLifecycles.unmount(props);
    parcels.get(props.name)?.stopPropsListener();
    parcels.delete(props.name);
    return result;
  },
});
