import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import path from "path";
import { vuetifyDir } from "./vite.resolve-deps";
import { d2eVersionDefine } from "./vite.d2e-version";

export default defineConfig({
  plugins: [vue()],
  define: d2eVersionDefine,
  resolve: {
    dedupe: ["vue", "vuetify"],
    alias: [
      {
        find: "@d2e/ui/tokens.css",
        replacement: path.resolve(
          __dirname,
          "../../../atlas/libs/d2e-ui/src/tokens/tokens.css",
        ),
      },
      {
        find: "@d2e/ui",
        replacement: path.resolve(
          __dirname,
          "../../../atlas/libs/d2e-ui/src/index.ts",
        ),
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
    // @ohdsi/atlas-ui wraps Vuetify components, which import .css side-effect
    // files directly. Node's ESM loader can't handle those; inlining vuetify
    // routes it through Vite's own transform pipeline instead (same fix
    // vue-mri-ui-lib's vite.config.ts test.deps.inline uses).
    server: {
      deps: {
        inline: ["vuetify", "@ohdsi/atlas-ui"],
      },
    },
  },
});
