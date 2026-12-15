import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import path from "path";
import { vuetifyDir } from "./vite.resolve-deps";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      {
        find: "@d2e/ui/tokens.css",
        replacement: path.resolve(
          __dirname,
          "../../libs/d2e-ui/src/tokens/tokens.css",
        ),
      },
      {
        find: "@d2e/ui",
        replacement: path.resolve(__dirname, "../../libs/d2e-ui/src/index.ts"),
      },
      // Match vite.config: resolve @d2e/ui's bare `vuetify/components` imports
      // to the installed copy (hoisted or app-local).
      {
        find: /^vuetify\/(components|directives)(\/(.+))?$/,
        replacement: path.join(vuetifyDir, "lib/$1$2"),
      },
    ],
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
