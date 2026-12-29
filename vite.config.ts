import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    // `vp check` reads only the root config; keep the dashboard's existing
    // Svelte formatting (SvelteKit style).
    overrides: [
      {
        files: ["apps/runs-dashboard/**/*.svelte"],
        options: { useTabs: true, singleQuote: true, printWidth: 100 },
      },
    ],
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  server: { port: 5174, strictPort: true },
});
