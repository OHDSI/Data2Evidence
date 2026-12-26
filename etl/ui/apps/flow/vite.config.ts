import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import cssInjectedByJsPlugin from "vite-plugin-css-injected-by-js";
import basicSsl from "@vitejs/plugin-basic-ssl";

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const isProduction = mode === "production";
  const isBuild = command === "build";
  const entryFile = "lifecycles.tsx";

  console.log("Production :", isProduction);
  console.log("Build      :", isBuild);
  console.log("Entry      :", entryFile);

  return {
    mode,
    define: { "process.env.NODE_ENV": `"${mode}"` },
    css: {
      preprocessorOptions: {
        scss: {
          api: "modern-compiler",
        },
      },
    },
    resolve: {
      alias: {
        "~": path.resolve(__dirname, "./src"),
        "monaco-editor/esm/vs": path.resolve(
          __dirname,
          "../../node_modules/monaco-editor/esm/vs"
        ),
      },
    },
    plugins: [
      {
        name: "commonjs-es-import-watch-fix",
        enforce: "pre",
        shouldTransformCachedModule({ resolvedSources }) {
          return Object.values(resolvedSources).some(({ id }) =>
            id.endsWith("?commonjs-es-import")
          )
            ? true
            : null;
        },
      },
      cssInjectedByJsPlugin(),
      react(),
      basicSsl({
        name: "flow-localhost",
        domains: ["localhost"],
        certDir: "./.devServer/cert",
      }),
    ],
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "single-spa",
        "single-spa-react",
        "monaco-editor",
      ],
    },
    worker: {
      format: "es",
    },
    build: {
      commonjsOptions: {
        include: [/node_modules/],
      },
      outDir: isProduction
        ? path.resolve(__dirname, "../../resources/flow")
        : path.resolve(__dirname, "dist"),
      emptyOutDir: true,
      minify: isProduction,
      lib: {
        entry: path.resolve(__dirname, `src/${entryFile}`),
        fileName: () => "lifecycles.js",
        formats: ["system"],
      },
      rollupOptions: {
        treeshake: true,
        onwarn(warning, warn) {
          // Suppress warnings about /* @__PURE__*/ comments in @d4l/web-components-library
          if (
            warning.code === "INVALID_ANNOTATION" &&
            warning.loc?.file?.includes("@d4l/web-components-library")
          ) {
            return;
          }
          warn(warning);
        },

        external: ["react", "react-dom", "react-router-dom", "@emotion/react"],
        output: {
          globals: {
            react: "React",
            "react-dom": "ReactDom",
            "react/jsx-runtime": "ReactJsxRuntime",
          },
          entryFileNames: "lifecycles.js",
          format: "system",
        },
      },
    },
    server: {
      port: 8083,
      cors: true,
      proxy: {
        "/etl-api": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
        "/jobplugins": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
        "/mapping": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
        "/resources/concept-mapping": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
        "/white-rabbit": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
        "/system-portal": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
        "/backend": {
          target: "https://localhost:41100",
          changeOrigin: true,
          secure: false,
        },
      },
    },
    preview: {
      port: 8083,
    },
  };
});
