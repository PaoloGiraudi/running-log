# AGENTS.md

Running Log is a self-hosted running tracker: a SvelteKit dashboard and a
FitoTrack GPX ingest Worker sharing one Cloudflare D1 database. This file covers
the repository conventions and the `runs` schema; each app also documents
itself in `apps/<name>/AGENTS.md`.

## Repo layout

```
README.md              quick start and overview
SETUP.md               local dev, deploy, Cloudflare Access, FitoTrack, updates
install.sh             one-command local/Cloudflare installer
tracker.sh             local command dispatcher (create, setup, dev, deploy, update)
VERSION                release version read by the updater
opencode.json          OpenCode project config (Svelte MCP + plugin)
package.json           workspace root (Vite+ via catalog)
pnpm-workspace.yaml    workspace, catalog, allowBuilds
vite.config.ts         root format/lint configuration for vp staged
migrations/
  runs/                numbered *.sql applied to the D1 `runs` database
scripts/               setup, deploy, Access, updater and installer helpers
  test/                zero-dependency updater/installer/config tests
packages/
  create-runs-tracker/ local scaffold tool, copies a runs-only template
apps/
  fitotrack-ingest/    Cloudflare Worker ingesting FitoTrack GPX exports into D1
  runs-dashboard/      SvelteKit runs dashboard (Workers + D1 + Access, PWA)
infra/                 optional Terraform for Cloudflare Access
```

## Dependencies (pnpm workspace + Vite+)

The apps form one pnpm workspace: root `pnpm-workspace.yaml` declares
`packages: apps/*` plus `packages/*`, there is a single root `pnpm-lock.yaml`,
and `vp` (run from any app folder) resolves to the workspace-local vite-plus.
Shared toolchain versions live once in the workspace `catalog:` and apps
reference them as `"catalog:"`. The `vite` catalog entry is the Vite+ core
alias pinned exact on purpose - bump `vite` and `vite-plus` together as a
deliberate toolchain change, then re-check every app.

Updating:

- See what's stale: `vp outdated -r` (recursive; includes the root). Do not
  add `-w`/`--workspace-root` here; it hides every app's dependencies.
- Shared/catalog deps: `vp add <pkg>@<version> --save-catalog`, then
  `vp install`.
- App-only deps: `vp update` from inside that app (within semver ranges),
  `vp update -L` for majors.
- NEVER `vp update -L` a catalog dep inside an app: it replaces the
  `catalog:` reference with a pinned version and desyncs the apps. Bump the
  catalog instead.
- Every app that uses `@sveltejs/kit` must also list `vite-plus` as a direct
  devDependency. Without it pnpm resolves a different `vite-plus`/Vite
  instance for the app and SvelteKit's dev plugin fails under `vp test`.
- After pulling: `vp install`.
- Verify per app: `vp check && vp test` for runs-dashboard;
  `npm test` for fitotrack-ingest (plain node:test, no vp). Browser tests need
  `pnpm --filter runs-dashboard exec playwright install chromium` once.
- Whole repo: `vp check` from the root (format + lint + type-aware check); it
  does not run tests.

Root scripts (run with `vp run <script>` from the repo root):

- `pnpm run create` - interactive Cloudflare setup wizard; `-- --dry-run`
  rehearses without deploying Workers.
- `pnpm run setup` - create/attach the D1 database, apply migrations, write dev
  vars (`--local-only` for offline dev); `--domain/--emails` provision Access
  via Terraform, `--tz` sets the ingest display timezone.
- `pnpm run dev` / `dev:runs-dashboard` - dashboard dev server on port 5174.
- `pnpm run check` / `check:runs-dashboard` - svelte-check.
- `pnpm run test` / `test:runs-dashboard` - unit + Vitest Browser Mode tests.
- `pnpm run test:e2e:runs-dashboard` - Playwright suite against a mock-mode
  `vp dev`; needs `.dev.vars` with `MOCK_DATA=1` and empty `ACCESS_*`.
- `pnpm run build` / `build:runs-dashboard` - adapter build.
- `pnpm run deploy:runs` - deploy ingest Worker, its ENDPOINT_TOKEN secret, then
  the dashboard build + deploy.
- `pnpm run test:installer` - installer/updater/config tests under `scripts/test`.

Install scripts are gated by `allowBuilds` in `pnpm-workspace.yaml`: only
`esbuild` and `workerd` run anything.

## Commit hooks and CI

Git hooks are Vite+ managed at the repo root: `prepare` runs `vp config`, which
installs the dispatcher under `.vite-hooks/_`. The tracked
`.vite-hooks/pre-commit` runs `vp staged` and then, for each app with staged
changes, `vp check`, its `check` script and its `test` script. Use
`VP_GIT_HOOKS=0 git commit ...` to skip it for one commit.

`.github/workflows/ci.yml` runs on every pull request and push to `main`:
format/lint/types, dashboard unit/browser/E2E tests plus build and deploy dry
runs, ingest tests, and installer/updater tests. The dashboard job renders the
gitignored local Wrangler configs from the tracked templates before building.
Superseded runs are cancelled through `concurrency`.

The Vitest run disables Cloudflare remote bindings in test mode; `vp dev`
keeps remote bindings.

## Configuration templates

Tracked `apps/*/wrangler.template.*` files contain neutral placeholders only.
Setup renders gitignored `wrangler.jsonc` / `wrangler.toml` from them; the
rendered files are the local source of truth and `.runs-tracker/config.json`
mirrors non-secret choices as a fallback for missing files. Never commit
rendered configs, `.dev.vars`, `.env*`, `.runs-tracker/`, Terraform state or
`infra/terraform.tfvars`.

## Installer and updater

`install.sh` is the one-command entry. A remote install clones this repository
and runs `scripts/install.mjs`; running it inside a standalone clone configures
that clone in place. `packages/create-runs-tracker/` is a local scaffold tool
that copies a generated runs-only template and runs its setup.

- `scripts/tracker.mjs` dispatches `create`, `setup`, `dev`, `deploy`,
  `update` and `--version`.
- `scripts/lib/update.mjs` implements fast-forward-only updates, default-branch
  detection, pending-update resume, cached/throttled update notices and
  standalone-clone gating. It never stashes, resets, force-pushes or overwrites
  tracked work; `--deploy` is explicit and never implied by `--yes`.
- `.runs-tracker/pending-update.json` makes failed post-update steps resumable.
- `scripts/lib/plan.mjs` builds read-only setup plans. `create --dry-run`,
  `setup --dry-run`, `install.sh --dry-run` (cloud or local) and
  `deploy:runs --dry-run` write no files, call only read-only discovery, and
  never create or deploy cloud resources. Real `create` prints the same plan
  and asks for confirmation before provisioning; `--no-deploy` provisions
  without publishing Workers.
- `packages/create-runs-tracker/template-base/` holds the committed README,
  SETUP and agent prompt copied into generated projects.
- Verify the scaffold with
  `node packages/create-runs-tracker/index.mjs /tmp/runs-test --no-setup --no-install --no-git`.

## Migrations

Canonical schema definitions live in `migrations/runs/`. Add tables or columns
by creating a new numbered `*.sql` file - never edit an applied migration.

```sh
cd apps/runs-dashboard
pnpm exec wrangler d1 migrations apply runs --local    # dev
pnpm exec wrangler d1 migrations apply runs --remote   # deployed
```

`pnpm run setup` runs both for you. Migrations are tracked in D1's
`d1_migrations` table.

## `runs` database schema

### `sizes`

Clothing and shoe sizes per brand, with an optional model (`model` NULL means a
generic brand size). Uniqueness is enforced by `idx_sizes_unique` on
`(brand, item_type, COALESCE(model, ''))`.

### `shoes`

Running-shoe rotation. One row per pair owned; many runs reference one shoe.
Created and edited on the dashboard's `/shoes` page; the ingest Worker only
references a `shoe_id` at insert time. Columns: `id`, `brand`, `model`,
`nickname`, `purchased_on`, `retired_on` (NULL = still in use), `is_default`,
`target_km` (NULL = use the account's `settings.shoe_target_km`), `notes`,
`created_at`.

### `runs`

One row per run, GPS or manual. Avg pace is derived in `v_runs`, never stored.
Columns: `id`, `started_at`, `duration_s`, `distance_m`, `title`, `source`,
`external_id`, `is_race`, `shoe_id`, `shoe_source`, `notes`, `splits`, `gpx`,
`created_at`, `updated_at`, `pb_checked_at`.

- `source` records provenance (`fitotrack`, `manual`, or a legacy import label).
- `pb_checked_at` marks when the dashboard detected standard-distance efforts
  for the run; NULL = pending, `'skipped'` = too short to cover a standard PB
  distance.
- `shoe_source` is `none`, `ingest` or `manual`. `manual` records a human
  choice (including deliberate no-shoe) and must not be overwritten.
- Idempotent imports: unique partial index `idx_runs_source_external` on
  `(source, external_id)` where `external_id IS NOT NULL`. Multiple NULL
  `external_id` rows are allowed.

### `tags` and `run_tags`

Free-form labels on runs (`race`, `intervals`, `treadmill`, ...). Names are
normalized lowercase, unique with NOCASE, and capped per run by the dashboard
editor. `run_tags(run_id, tag_id)` has composite PK and cascade deletes; tags
with no runs are pruned.

### `personal_bests`

PB history includes manual entries and automatic standard-distance efforts
(`source='auto'`) detected from runs' GPX tracks or entered splits. Current PB
per distance = `MIN(time_s)`; use `v_current_pbs`. Columns: `id`,
`distance_m`, `label`, `time_s`, `achieved_on`, `run_id`, `notes`, `source`,
`created_at`. Manual rows are never deleted; automatic rows are derived per
run and replaced when that run is rechecked (editing an automatic row promotes
it to a manual correction). Interval sessions (tagged, titled, or detected from
the track) and physically implausible efforts are ignored. The dashboard
analyses a bounded batch of unchecked runs per request (one by default),
committing each run atomically so a backlog drains across requests without
exceeding Worker CPU limits, and `run_id` links an automatic effort to its run.

### `settings`

Dashboard presentation preferences, one row per Cloudflare Access email,
created on first request. Columns: `id`, `email` (unique), `name`, `tz`,
`shoe_target_km` (default 700, seeded from the deployment's
`DEFAULT_SHOE_TARGET_KM` var), `created_at`, `updated_at`. Holds no
credentials.

### Views

- `v_runs`: runs + derived `avg_pace_s_per_km` (REAL) and `avg_pace` (`M'SS"`).
- `v_shoe_mileage`: run count + `total_km` per shoe.
- `v_current_pbs`: fastest PB per distance.

## Shared conventions

- All dates/times: ISO-8601 TEXT, UTC.
- `size` stores the brand's label as printed on the tag. Do not normalize.
- Before any INSERT/UPDATE/DELETE you do not already have user consent for in
  this turn, state the exact row and confirm.
- **Never `SELECT *` from `runs`.** The `runs.gpx` column holds raw XML (up to
  ~160 KB per row). Always project the specific columns you need and omit `gpx`
  unless you actually need the GPS track. Query through `v_runs` /
  `v_shoe_mileage` / `v_current_pbs` where possible.
- The dashboard logs manual runs (no GPX), corrects runs (title, shoe, notes,
  race flag, tags) and writes `shoes`, `personal_bests` and `settings`; the
  ingest Worker only inserts runs. Prefer upserts over delete+insert. Destructive
  ops (DELETE/DROP/ALTER) need explicit consent.
- Ad-hoc SQL against the deployed database:
  `cd apps/runs-dashboard && pnpm exec wrangler d1 execute runs --remote --json --command "..."`.

## App-specific instructions

- `apps/fitotrack-ingest/AGENTS.md` - FitoTrack GPX ingest Cloudflare Worker.
- `apps/runs-dashboard/AGENTS.md` - runs dashboard (read + run corrections).

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Imports

Import `defineConfig` from `vite-plus` in `vite.config.ts`. Import test APIs (`describe`, `it`/`test`, `expect`, `vi`, hooks) from `vite-plus/test`, not from `vitest` or `@jest/globals`. A single `vite-plus` install provides them; `vp test` resolves its bundled Vitest 5 even if `vitest` is not in `package.json`, so run `tsc` and `vp lint` to catch leftover `vitest` imports that npm hoisting masks.

- Keep test configuration in the `test` block of `vite.config.ts` and remove `vitest.config.*` — Vitest loads `vitest.config.*` before `vite.config.ts` and ignores `test` settings in `vite.config.ts` while it exists.
- Custom matchers (`expect.extend`): declare methods directly on `interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown>` inside `declare module 'vite-plus/test'` with `import 'vite-plus/test'`. Keeping `declare module 'vitest'` requires a direct `vitest` dependency pinned to Vite+'s exact bundled version. Return `R` for synchronous matchers and `Promise<void>` for asynchronous matchers. Avoid legacy `Assertion<T>` declarations that return the received type, `unknown` or `any`. Keep generic defaults identical or `tsc` reports `TS2428`.
- Register jest-dom matchers with `import '@testing-library/jest-dom/vitest'` in a file listed in `test.setupFiles` or in each test file that uses them. The root entry targets Jest. For type checking, include the TypeScript setup file in `tsconfig.json` or add `@testing-library/jest-dom/vitest` to `compilerOptions.types`. The `types` entry loads declarations only. With jest-dom `<8` or `TS2428`/`TS2320` in `node_modules` `.d.ts` files, set `skipLibCheck: true` and verify matcher types in `.ts` files with `@ts-expect-error` probes. For global test types without a direct `vitest` dependency, use `"vite-plus/test/globals"` in `tsconfig.json` `types` instead of `"vitest/globals"`.
- Migrating from Jest? Follow `node_modules/vite-plus/docs/guide/migrate-jest.md`: `vp migrate` does not convert Jest tests or config. Move `jest.config.*` into `test` in `vite.config.ts` (merge `setupFiles` + `setupFilesAfterEnv` into `test.setupFiles`), convert `jest.*` to `vi` from `vite-plus/test`, rewrite `moduleNameMapper` aliases/extension regexes (anchor with `^.*` and absolute paths), remove `'jest'` from `tsconfig` `types`, and uninstall `jest`, `ts-jest`/`babel-jest`, `@types/jest`, and `jest-environment-*`.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->
