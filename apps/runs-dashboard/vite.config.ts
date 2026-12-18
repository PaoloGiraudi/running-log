import adapter from "@sveltejs/adapter-cloudflare";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig, lazyPlugins } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

export default defineConfig({
  plugins: lazyPlugins(() => [
    sveltekit({
      preprocess: vitePreprocess(),
      // Deployed on Cloudflare Workers. Smart placement is enabled in
      // wrangler.jsonc, so the Worker runs close to the D1 primary instead of
      // at the edge. Deployment is manual: `pnpm deploy:runs-dashboard` from
      // the repo root (see SETUP.md).
      adapter: adapter(),

      // CSRF: the default same-origin check is kept. The app is served from a
      // custom domain behind Access, and the only POST endpoints are
      // /settings and /logout (SvelteKit checks Origin against the request
      // URL, which matches on a custom domain). No wildcard.
      csp: {
        mode: "auto",
        directives: {
          "default-src": ["self"],
          "script-src": ["self"],
          "style-src": ["self", "unsafe-inline"],
          // OpenStreetMap tiles for the run-detail Leaflet map only.
          "img-src": [
            "self",
            "data:",
            "https://tile.openstreetmap.org",
            "https://*.tile.openstreetmap.org",
          ],
          "font-src": ["self"],
          "connect-src": ["self"],
          "worker-src": ["self"],
          "manifest-src": ["self"],
          "object-src": ["none"],
          "base-uri": ["none"],
          "form-action": ["self"],
          "frame-ancestors": ["none"],
        },
      },
    }),
  ]),
  // Unit suites (`src/**/*.test.ts`) run in Node; the sheet/form interactions
  // run in a real headless Chromium via Vitest Browser Mode with the
  // Playwright provider. Browser tests mount components, so the
  // server actions are covered by the E2E suite (`tests/e2e`).
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "browser",
          include: ["tests/browser/**/*.test.ts"],
          setupFiles: ["tests/browser/setup.ts"],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
