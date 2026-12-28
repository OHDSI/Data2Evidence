import { createApp } from "vue";
import { createPinia } from "pinia";
import { createVuetify } from "vuetify";
import { buildVuetifyOptions } from "atlas3-ui";
import "vuetify/styles";
import "atlas3-ui/style.css";
import "@d2e/ui/tokens.css";
import "./global.css";
import App from "./App.vue";

createApp(App).use(createPinia()).use(createVuetify(buildVuetifyOptions())).mount("#root");
