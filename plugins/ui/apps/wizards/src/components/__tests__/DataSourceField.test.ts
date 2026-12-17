import { mount } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import DataSourceField from "../DataSourceField.vue";

const mountField = (sourceName = "OMOP HANA") =>
  mount(DataSourceField, { props: { sourceName }, global: { plugins: [createVuetify()] } });

describe("DataSourceField", () => {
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
});
