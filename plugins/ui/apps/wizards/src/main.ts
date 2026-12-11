/**
 * Standalone development entry (index.html, `bun start`): mounts the wizards
 * app without a host portal. The portal and Atlas use lifecycles.ts.
 */
import { createApp } from "vue";
import { createPinia } from "pinia";
import { createVuetify } from "vuetify";
import { buildVuetifyOptions } from "@ohdsi/atlas-ui";
import "@ohdsi/atlas-ui/style.css";
import "@d2e/ui/tokens.css";
import "./global.css";
import App from "./App.vue";

createApp(App)
  .use(createPinia())
  .use(createVuetify({ ...buildVuetifyOptions(), theme: false }))
  .mount("#root");
