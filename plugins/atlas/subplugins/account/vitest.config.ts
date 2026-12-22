import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import path from "path";
import { d2eUiSrc, vuetifyDir } from "./vite.resolve-deps";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      {
        find: "@d2e/ui/tokens.css",
        replacement: path.join(d2eUiSrc, "tokens/tokens.css"),
      },
      {
        find: "@d2e/ui",
        replacement: path.join(d2eUiSrc, "index.ts"),
      },
      {
        find: /^vuetify\/(components|directives)(\/(.+))?$/,
        replacement: path.join(vuetifyDir, "lib/$1$2"),
      },
      { find: /^vuetify$/, replacement: path.join(vuetifyDir, "lib/framework.js") },
    ],
    // @d2e/ui's `vue` imports must hit this plugin's copy, not plugins/ui's.
    dedupe: ["vue"],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    // Vuetify components import .css side-effect files, which Node's ESM
    // loader can't handle; inlining routes them through Vite instead.
    server: {
      deps: {
        inline: ["vuetify"],
      },
    },
  },
});
