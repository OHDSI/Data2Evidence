/**
 * Standalone development entry (index.html, `bun start`): mounts the wizards
 * app without a host portal. The portal and Atlas use lifecycles.ts.
 *
 * In Atlas the host's own Vuetify supplies the base styles (its reset clears
 * native input borders) and the theme (`--v-theme-*` on :root, which gives
 * menus their surface colour), so lifecycles.ts loads neither. With no host
 * here, this entry loads both itself; without them the D2eSelect year pickers
 * draw a native input box and open a see-through menu.
 */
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
