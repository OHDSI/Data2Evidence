import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "node:path";

// Builds the distributable artifact. The Atlas apps take this package as a
// file: dev dependency and import dist/, so run this build before an app
// build or test.
export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: path.resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "index.js",
      cssFileName: "index",
    },
    rollupOptions: {
      // vue and vuetify are peer dependencies and must never be bundled.
      external: ["vue", "vuetify", /^vuetify\//, "markdown-it"],
    },
    cssCodeSplit: false,
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
  },
});
