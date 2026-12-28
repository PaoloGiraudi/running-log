#!/usr/bin/env node
// Build the standalone scaffold template from this repository: only the runs
// stack (dashboard + ingest + migrations + setup scripts + Access Terraform).
// Run on demand while developing the installer (index.mjs also rebuilds a
// missing template):
//
//   node packages/create-runs-tracker/scripts/sync-template.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.resolve(PKG, "../..");
const OUT = path.join(PKG, "template");
const BASE = path.join(PKG, "template-base");

const SKIP_DIRS = new Set([
  "node_modules",
  ".svelte-kit",
  ".wrangler",
  "test-results",
  "playwright-report",
  "blob-report",
  ".vitest",
  ".terraform",
  "coverage",
  ".turbo",
]);
const SKIP_FILES = new Set([
  ".dev.vars",
  ".env",
  ".env.local",
  "pnpm-lock.yaml",
  "terraform.tfvars",
  "terraform.tfstate",
  ".terraform.lock.hcl",
]);

function shouldSkip(name) {
  if (SKIP_DIRS.has(name)) return true;
  if (SKIP_FILES.has(name)) return true;
  if (name.startsWith("terraform.tfstate.")) return true;
  if (name.startsWith(".env.") && name !== ".env.example") return true;
  return false;
}

function copy(src, dest) {
  const stat = fs.lstatSync(src);
  if (stat.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(src))) return;
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) copy(path.join(src, entry), path.join(dest, entry));
    return;
  }
  if (shouldSkip(path.basename(src))) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// Committed pieces that are copied verbatim: README, SETUP, the agent prompt.
copy(BASE, OUT);

// Only the runs product files: apps, schema, setup scripts and docs.
for (const relative of [
  "apps/runs-dashboard",
  "apps/fitotrack-ingest",
  "migrations/runs",
  "infra",
  "install.sh",
  "tracker.sh",
  "VERSION",
  "scripts/install.mjs",
  "scripts/tracker.mjs",
  "scripts/update.mjs",
  "scripts/setup.mjs",
  "scripts/deploy.mjs",
  "scripts/create.mjs",
  "scripts/access-setup.mjs",
  "scripts/lib/ansi.mjs",
  "scripts/lib/config.mjs",
  "scripts/lib/plan.mjs",
  "scripts/lib/update.mjs",
  "scripts/test",
]) {
  copy(path.join(ROOT, relative), path.join(OUT, relative));
}

// The workspace catalog is what makes `catalog:` versions resolve. The
// scaffold is runs-only, so drop the `packages/*` glob. Pin the
// toolchain to the versions this repo actually verifies: a fresh range-only
// install can pick a newer adapter-cloudflare that imports node:async_hooks,
// which needs nodejs_compat and breaks `pnpm run dev` on the default config.
const workspacePins = {
  "@sveltejs/adapter-cloudflare": "8.0.0",
  "@sveltejs/kit": "3.0.0",
  "@sveltejs/vite-plugin-svelte": "7.3.1",
  svelte: "5.57.1",
  "svelte-check": "4.7.6",
  typescript: "6.0.3",
  wrangler: "4.147.0",
  "vite-plus": "1.8.0",
  vitest: "5.1.1",
  "@vitest/browser-playwright": "5.1.1",
};
let workspace = fs
  .readFileSync(path.join(ROOT, "pnpm-workspace.yaml"), "utf8")
  .replace(/^  - "packages\/\*"\n/m, "");
for (const [name, version] of Object.entries(workspacePins)) {
  const key = name.startsWith("@") ? `"${name}"` : name;
  const pattern = new RegExp(`^(  ${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}): .*$`, "m");
  workspace = workspace.replace(pattern, `$1: ${version}`);
}
fs.writeFileSync(path.join(OUT, "pnpm-workspace.yaml"), workspace);

// The tracked `wrangler.template.*` files are copied with the apps and already
// contain neutral placeholders; setup renders the gitignored Wrangler configs
// from them and keeps local choices in .runs-tracker/config.json.

// Root manifest. No git hooks and no other apps: just the runs stack.
const rootPackage = {
  name: "running-log",
  private: true,
  type: "module",
  scripts: {
    create: "node scripts/create.mjs",
    setup: "node scripts/setup.mjs",
    tracker: "node scripts/tracker.mjs",
    update: "node scripts/tracker.mjs update",
    "update:check": "node scripts/tracker.mjs update --check",
    "test:installer": "node --test scripts/test/*.test.mjs",
    "access:setup": "node scripts/access-setup.mjs",
    "deploy:runs": "node scripts/deploy.mjs",
    dev: "pnpm --filter runs-dashboard run dev",
    "dev:runs-dashboard": "pnpm --filter runs-dashboard run dev",
    build: "pnpm --filter runs-dashboard run build",
    "build:runs-dashboard": "pnpm --filter runs-dashboard run build",
    "deploy:runs-dashboard":
      "pnpm --filter runs-dashboard run build && pnpm --filter runs-dashboard run deploy",
    check: "pnpm --filter runs-dashboard run check",
    "check:runs-dashboard": "pnpm --filter runs-dashboard run check",
    test: "pnpm --filter runs-dashboard run test",
    "test:runs-dashboard": "pnpm --filter runs-dashboard run test",
    "test:e2e": "pnpm --filter runs-dashboard run test:e2e",
    "test:e2e:runs-dashboard": "pnpm --filter runs-dashboard run test:e2e",
  },
  devDependencies: {
    vite: "catalog:",
    "vite-plus": "catalog:",
    wrangler: "catalog:",
  },
  packageManager: "pnpm@11.18.0",
  devEngines: {
    packageManager: {
      name: "pnpm",
      version: "11.18.0",
      onFail: "download",
    },
  },
};
fs.writeFileSync(path.join(OUT, "package.json"), `${JSON.stringify(rootPackage, null, 2)}\n`);

fs.writeFileSync(
  path.join(OUT, ".gitignore"),
  [
    "# Dependencies",
    "node_modules/",
    "",
    "# Cloudflare / build output",
    ".wrangler/",
    ".svelte-kit/",
    "dist/",
    "build/",
    "",
    "# Local state, cached update checks, and Wrangler configs rendered by setup",
    ".runs-tracker/",
    "apps/runs-dashboard/wrangler.jsonc",
    "apps/fitotrack-ingest/wrangler.toml",
    "",
    "# Secrets - never commit",
    ".dev.vars",
    ".env",
    ".env.*",
    "!.env.example",
    "*.pem",
    "",
    "# Terraform",
    ".terraform/",
    "terraform.tfstate",
    "terraform.tfstate.*",
    "infra/terraform.tfvars",
    "",
    "# Test artifacts",
    "test-results/",
    "playwright-report/",
    "blob-report/",
    ".vitest/",
    "",
    "# OS",
    ".DS_Store",
    "",
  ].join("\n"),
);

console.log(`template written to ${path.relative(ROOT, OUT)}`);
