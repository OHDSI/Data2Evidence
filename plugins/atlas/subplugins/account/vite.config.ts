import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import vuetify from "vite-plugin-vuetify";
import cssInjectedByJsPlugin from "vite-plugin-css-injected-by-js";
import path from "path";
import { d2eUiSrc, vuetifyDir } from "./vite.resolve-deps";

// vue is externalized (Atlas3's host shims it); CSS stays JS-injected rather
// than split into style.css, which 404s on parcel mounts when absent.
export default defineConfig(() => {
  return {
    plugins: [vue(), vuetify({ autoImport: true }), cssInjectedByJsPlugin()],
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
    },
    build: {
      outDir: path.resolve(__dirname, "dist"),
      emptyOutDir: true,
      lib: {
        entry: path.resolve(__dirname, "src/main.ts"),
        formats: ["system"],
        fileName: "index",
      },
      rollupOptions: {
        external: ["vue"],
        output: {
          format: "system",
          globals: { vue: "vue" },
        },
      },
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify(
        process.env.NODE_ENV || "production",
      ),
    },
  };
});
