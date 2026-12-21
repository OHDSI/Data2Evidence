import { createApp } from "vue";
import { createPinia } from "pinia";
import { createVuetify } from "vuetify";
import { buildVuetifyOptions } from "@ohdsi/atlas-ui";
import "vuetify/styles";
import "@ohdsi/atlas-ui/style.css";
import "@d2e/ui/tokens.css";
import "./global.css";
import App from "./App.vue";

createApp(App).use(createPinia()).use(createVuetify(buildVuetifyOptions())).mount("#root");
