import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WizardsErrorBoundary from "../WizardsErrorBoundary.vue";

const Fine = defineComponent({ setup: () => () => h("p", "the wizards") });
const Broken = defineComponent({
  setup() {
    throw new Error("boom");
  },
});

const mountWith = (child: ReturnType<typeof defineComponent>) =>
  mount(WizardsErrorBoundary, { slots: { default: () => h(child) } });

describe("WizardsErrorBoundary", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the app when nothing fails", () => {
    const wrapper = mountWith(Fine);

    expect(wrapper.text()).toBe("the wizards");
    expect(wrapper.find("h2").exists()).toBe(false);
  });

  it("replaces the app with the React wizard's Wizards Error panel when it fails", async () => {
    const wrapper = mountWith(Broken);
    await nextTick();

    expect(wrapper.get("h2").text()).toBe("Wizards Error");
    expect(wrapper.get("p").text()).toBe("An error occurred while loading the Wizards application.");
    expect(wrapper.get("summary").text()).toBe("Error Details");
    const details = wrapper.findAll("pre").map((pre) => pre.text());
    expect(details[0]).toBe("Error: boom");
    expect(JSON.parse(details[1])).toEqual({ info: expect.any(String) });
    expect(wrapper.text()).not.toContain("the wizards");
    expect(console.error).toHaveBeenCalledWith("[Wizards] Error:", expect.any(Error), expect.any(String));
  });
});
