import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * A sample app as it runs inside the home page. Its own files stay as they are; here it keeps its pages in memory, and
 * starts at the one its address names after #, and gets the script that lets the home page edit it. Paths are relative, so it works in any
 * folder. Its CSS stays as written, because the page shows the rules while they change. One plain script: a sandboxed
 * frame can't load modules.
 */
export const embed = (name) =>
  defineConfig({
    configFile: false,
    root: at(`../samples/${name}`),
    base: "./",
    define: { __SAMPLE__: JSON.stringify(name) },
    plugins: [
      {
        name: "in-the-home-page",
        enforce: "pre",
        transform: (code, id) =>
          id.endsWith("/src/main.jsx")
            ? `import ${JSON.stringify(at("edit.js"))};\n${code.replaceAll("<BrowserRouter>", '<BrowserRouter initialEntries={[location.hash.slice(1) || "/"]}>').replaceAll("BrowserRouter", "MemoryRouter")}`
            : undefined,
      },
      react(),
      {
        name: "plain-script",
        transformIndexHtml: {
          order: "post",
          handler: (html) =>
            html.replace(/<script type="module" crossorigin/, "<script defer").replace(/<link rel="stylesheet" crossorigin/, '<link rel="stylesheet"'),
        },
      },
    ],
    logLevel: "warn",
    build: {
      assetsInlineLimit: 30_000,
      outDir: at(`../dist/samples/${name}`),
      emptyOutDir: true,
      cssMinify: false,
      modulePreload: false,
      rolldownOptions: { output: { format: "iife" } },
    },
  });
