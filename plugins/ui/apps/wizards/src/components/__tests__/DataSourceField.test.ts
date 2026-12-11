import { mount } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import DataSourceField from "../DataSourceField.vue";

const mountField = (sourceName = "OMOP HANA") =>
  mount(DataSourceField, { props: { sourceName }, global: { plugins: [createVuetify()] } });

describe("DataSourceField", () => {
  it("shows the source name", () => {
    expect(mountField().text()).toContain("OMOP HANA");
  });

  it("is read-only", () => {
    expect(mountField().find(".v-input--readonly").exists()).toBe(true);
  });
});
