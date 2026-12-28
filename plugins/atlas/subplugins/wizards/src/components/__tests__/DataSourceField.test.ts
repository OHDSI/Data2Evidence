import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, vi } from "vitest";
import { createVuetify } from "vuetify";
import DataSourceField from "../DataSourceField.vue";

const mountField = (sourceName = "OMOP HANA") =>
  mount(DataSourceField, { props: { sourceName }, global: { plugins: [createVuetify()] } });

function fakeLayout({ text, field, input }: { text: number; field: number; input: number }) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const width = this.tagName === "SPAN" ? text : this.classList.contains("v-input") ? field : 0;
    return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "INPUT" ? input : 0;
  });
}

const widthOf = (wrapper: ReturnType<typeof mountField>) =>
  (wrapper.find(".v-input").element as HTMLElement).style.width;

describe("DataSourceField", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the source name in a text box labelled Data source", () => {
    const input = mountField().find("input");
    expect(input.element.value).toBe("OMOP HANA");
    expect(input.attributes("type")).toBe("text");
    expect(mountField().find("label").text()).toBe("Data source");
  });

  it("is read-only, with no dropdown", () => {
    const field = mountField();
    expect(field.find(".v-input--readonly").exists()).toBe(true);
    expect(field.find("input").attributes("readonly")).toBeDefined();
    expect(field.find('[role="combobox"]').exists()).toBe(false);
  });

  it("is as wide as its text plus the field's icon and padding", async () => {
    fakeLayout({ text: 170, field: 300, input: 240 });
    const field = mountField("Data source unavailable");
    await flushPromises();
    expect(widthOf(field)).toBe("232px");
  });

  it("is at least 208px wide for a short name", async () => {
    fakeLayout({ text: 90, field: 300, input: 240 });
    const field = mountField("Demo");
    await flushPromises();
    expect(widthOf(field)).toBe("208px");
  });

  it("measures again when the name changes", async () => {
    fakeLayout({ text: 170, field: 300, input: 240 });
    const field = mountField("Loading data source...");
    await flushPromises();
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      const width = this.tagName === "SPAN" ? 200 : this.classList.contains("v-input") ? 300 : 0;
      return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    await field.setProps({ sourceName: "A much longer data source name" });
    await flushPromises();
    expect(widthOf(field)).toBe("262px");
  });
});
