import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import path from "path";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    dedupe: ["vue", "vuetify"],
    alias: [
      {
        find: "@d2e/ui/tokens.css",
        replacement: path.resolve(__dirname, "../../libs/d2e-ui/src/tokens/tokens.css"),
      },
      {
        find: "@d2e/ui",
        replacement: path.resolve(__dirname, "../../libs/d2e-ui/src/index.ts"),
      },
    ],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    server: {
      deps: {
        inline: ["vuetify", "atlas3-ui"],
      },
    },
  },
});
