/**
 * Runs the dashboard modal and iframe parity scenarios against the Vue components (#3678).
 */
import { flushPromises, mount } from "@vue/test-utils";
import { h, nextTick, shallowRef, type Component } from "vue";
import ShinyDashboardIframe from "../components/ShinyDashboardIframe.vue";
import WizardDashboardModal from "../components/WizardDashboardModal.vue";
import { defineDashboardModalScenarios, type ModalProps, type MountedComponent } from "./dashboardModal.scenarios";

function mountVue<P extends object>(component: Component, props: P, toVueProps: (p: P) => object): MountedComponent<P> {
  const current = shallowRef(props);
  const wrapper = mount({ render: () => h(component, toVueProps(current.value)) }, { attachTo: document.body });
  return {
    container: wrapper.element.parentElement as HTMLElement,
    async setProps(next) {
      current.value = next;
      await flushPromises();
    },
    async update(change) {
      change();
      await flushPromises();
      await nextTick();
    },
    unmount: () => wrapper.unmount(),
  };
}

// React takes onClose/onRetry props; the Vue modal emits close/retry.
const modalProps = ({ onClose, onRetry, ...rest }: ModalProps) => ({ ...rest, onClose, onRetry });

defineDashboardModalScenarios({
  name: "Vue",
  mountModal: (props) => mountVue(WizardDashboardModal, props, modalProps),
  mountIframe: (props) => mountVue(ShinyDashboardIframe, props, (p) => p),
});
