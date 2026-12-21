import { flushPromises, mount } from "@vue/test-utils";
import { h, nextTick, shallowRef, type Component } from "vue";

export interface MountedComponent<P> {
  container: HTMLElement;
  setProps(props: P): Promise<void>;
  update(change: () => void): Promise<void>;
  unmount(): void;
}

export function mountComponent<P extends object>(component: Component, props: P): MountedComponent<P> {
  const current = shallowRef(props);
  const wrapper = mount({ render: () => h(component, current.value) }, { attachTo: document.body });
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
