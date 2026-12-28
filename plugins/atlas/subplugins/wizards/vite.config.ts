import path from "path";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import vuetify from "vite-plugin-vuetify";
import cssInjectedByJsPlugin from "vite-plugin-css-injected-by-js";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig(({ command, mode }) => {
  const isProduction = mode === "production";
  const isBuild = command === "build";

  console.log("Production :", isProduction);
  console.log("Build      :", isBuild);
  console.log("Entry      :", "lifecycles.ts");

  return {
    mode,
    define: { "process.env.NODE_ENV": `"${mode}"` },
    plugins: [
      cssInjectedByJsPlugin(),
      vue(),
      vuetify(),
      basicSsl({
        name: "wizards-localhost",
        domains: ["localhost"],
        certDir: "./.devServer/cert",
      }),
    ],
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
    optimizeDeps: {
      include: ["single-spa", "single-spa-vue"],
    },
    build: {
      commonjsOptions: {
        include: [/node_modules/],
      },
      outDir: path.resolve(__dirname, "dist"),
      emptyOutDir: true,
      minify: isProduction,
      lib: {
        entry: path.resolve(__dirname, "src/lifecycles.ts"),
        fileName: () => "index.system.js",
        formats: ["system"],
      },
      rollupOptions: {
        treeshake: true,
        ...(isBuild && isProduction
          ? {
              external: [],
              output: {
                entryFileNames: "index.system.js",
                format: "system",
              },
            }
          : {
              external: [],
            }),
      },
    },
    server: {
      port: 8084,
      cors: true,
    },
    preview: {
      port: 8084,
    },
  };
});
