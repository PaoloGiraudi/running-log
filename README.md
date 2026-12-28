<div align="center">
  <img src="docs/hero.png" alt="Running Log - a self-hosted running dashboard" width="100%" />
</div>

# Running Log

A self-hosted running dashboard on Cloudflare's free plan. It holds your runs,
shoes, personal bests, GPS traces and weekly mileage; FitoTrack on your phone
uploads new runs automatically.

[![MIT License](https://img.shields.io/github/license/PaoloGiraudi/running-log?style=flat-square&color=9ec5e8)](LICENSE)
[![Cloudflare Workers + D1](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-9ec5e8?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![SvelteKit 5](https://img.shields.io/badge/SvelteKit-5-9ec5e8?style=flat-square&logo=svelte&logoColor=white)](https://svelte.dev/)
[![Installable PWA](https://img.shields.io/badge/PWA-installable-9ec5e8?style=flat-square)](https://web.dev/explore/progressive-web-apps)

## Features

- **Overview** - week, month, year and all-time distance, time, pace and run
  count with an activity chart; recent runs and current PB cards.
- **Runs** - filter by year, shoe, source, tag or races only. Log treadmill or
  unrecorded runs by hand; correct any run's title, shoe, notes, distance, time,
  date, tags and race flag.
- **Run detail** - route map, per-km splits with moving-time pace and elevation
  gain, and automatic interval detection (warmup, reps, rests, cooldown) from
  GPS tracks or entered splits.
- **Personal bests** - standard-distance efforts detected automatically from
  GPS tracks and entered splits, with full history and improvement deltas;
  intervals and implausible efforts are ignored. Record or correct entries by
  hand.
- **Shoes** - rotation mileage against a configurable default target (700 km
  by default, chosen during setup and editable in Settings with a per-pair
  override), one default shoe for new runs, and retired pairs kept for history.
- **Installable PWA** - dark, responsive UI for desktop and phone with a cached
  offline shell.
- **Private by design** - Cloudflare Access (one-time PIN or SSO) in front of
  the dashboard, the Access JWT verified on every request, no passwords or
  third-party analytics, and one D1 database in your Cloudflare account.

## Quick start

Install a local copy without a Cloudflare account:

```sh
curl -fsSL https://raw.githubusercontent.com/PaoloGiraudi/running-log/main/install.sh | sh
```

The installer clones the repository into `./running-log`, asks local vs
Cloudflare, and for a local run creates a local D1 database and starts the
dashboard at <http://localhost:5173>.

From a checkout, the same command is `./install.sh`; `./install.sh my-dir`
chooses another target directory, and `./install.sh --cloud` starts the
Cloudflare setup wizard instead of a local run.

The dashboard can also be run directly from this checkout:

```sh
pnpm install
pnpm run setup --local-only
pnpm run dev
```

The local database starts empty; `MOCK_DATA=1` in
`apps/runs-dashboard/.dev.vars` serves synthetic demo fixtures instead. See
[`SETUP.md`](SETUP.md) for the full local and Cloudflare setup.

### Deploy to Cloudflare

```sh
pnpm run create
```

The wizard asks for the dashboard hostname, the email addresses allowed to
sign in, your timezone, and the default shoe mileage target (700 km unless you
change it). Pick a default shoe later with the checkbox on the Shoes page. It shows a complete plan of what will be created or reused, then
creates the D1 database, applies migrations, generates the ingest token,
provisions Cloudflare Access through Terraform, and offers to deploy both
Workers. At the end it prints the FitoTrack upload URL.

Preview the whole Cloudflare user flow without changing anything:

```sh
pnpm run create -- --dry-run
```

The dry run is read-only: it renders configs only in memory, checks account,
zone, D1 and Access where credentials permit, and never writes local files,
creates cloud resources, runs migrations, or deploys Workers. Use `--no-deploy`
on a real run to provision everything but skip publishing the Workers until
later.

Non-interactive Cloudflare setup:

```sh
export CLOUDFLARE_API_TOKEN=...       # Access: Apps and Policies Edit
pnpm run create -- --yes \
  --domain runs.example.com --emails you@example.com --tz UTC \
  --shoe-target-km 700
```

### Requirements for Cloudflare mode

- Node 22+ (24 recommended) and pnpm 11+ (`corepack enable`).
- A Cloudflare account with a domain (zone) added.
- **Zero Trust enabled once** in the Cloudflare dashboard (Zero Trust > Enable
  Access). This one step is manual because it creates the organization; the
  free plan is enough.
- Terraform 1.x, for Cloudflare mode.
- `pnpm exec wrangler login` once per machine.
- A short-lived Cloudflare API token with `Access: Apps and Policies` **Edit**
  and `Access: Organizations, Identity Providers, and Groups` **Edit**. The
  pre-filled link is in [`infra/README.md`](infra/README.md).

Cloudflare Access requires a custom domain; `*.workers.dev` cannot be protected.
That is why the dashboard asks for a hostname you own.

## Connect FitoTrack

Connect FitoTrack once: **Settings > Database > Auto Export > `workout-gpx` >
`http-post`** and paste the URL printed by the wizard:

```
https://fitotrack-ingest.<your-subdomain>.workers.dev/fitotrack/<ENDPOINT_TOKEN>
```

The token in the path is the only credential - treat it like a password. Rotate
it with `pnpm run setup --force` and redeploy.

## Managing your install

```sh
./tracker.sh dev       # local dashboard (local D1)
./tracker.sh setup --local-only
./tracker.sh deploy    # explicit deploy of both Workers
pnpm run check      # svelte-check
pnpm run test       # unit + browser tests
pnpm exec playwright install chromium   # once, for the browser tests
```

### Updates

A Git-cloned installation can check for a newer release and fast-forward the
code. The updater refuses to run if you have tracked local changes or local
commits that would be overwritten; it never stashes or resets work.

```sh
./tracker.sh update --check    # check GitHub without changing anything
./tracker.sh update            # review, then update local code
./tracker.sh update --deploy   # update local code, apply remote migrations, deploy
```

Updating local code does not deploy Workers or touch Cloudflare. `--deploy` is
a separate, explicit step. The `./tracker.sh` command shows a cached update notice
when a newer release is known; set `RUNS_TRACKER_NO_UPDATE_CHECK=1` to disable
the background check.

### Manual setup

If you prefer to run each step yourself, see [`SETUP.md`](SETUP.md). The short
version:

```sh
pnpm install
pnpm run create -- --dry-run   # print the complete plan, change nothing
pnpm run create                # confirm the plan and provision resources
pnpm run deploy:runs -- --dry-run   # inspect the deploy plan, upload nothing
pnpm run deploy:runs           # publish when ready
```

## How it works

```
FitoTrack (GPX auto-export)
        │  POST /fitotrack/<token>
        ▼
fitotrack-ingest Worker ──► Cloudflare D1 (`runs`) ◄── runs-dashboard (SvelteKit PWA)
                                                              ▲
                                                    Cloudflare Access
```

- **Dashboard** (`apps/runs-dashboard`) - SvelteKit + Svelte 5 on Cloudflare
  Workers; reads and writes D1, verifies the Cloudflare Access JWT on every
  request, installable PWA.
- **Ingest** (`apps/fitotrack-ingest`) - a small Worker that accepts
  FitoTrack's GPX auto-export and inserts new runs idempotently.
- **Database** (`migrations/runs`) - one D1 database (`runs`) with an
  append-only SQLite schema. Export it whenever you like with
  `pnpm exec wrangler d1 export runs --remote --output runs.sql`; D1 Time
  Travel keeps 30 days of point-in-time restores.
- **Tooling** - pnpm workspace + Vite+ (`vp`), wrangler per app, Terraform
  optional for Access (`infra/`).

## Privacy and data notes

- GPS traces and training history are sensitive. Keep the Access policy narrow,
  do not add analytics, and do not log request bodies (GPX) in the Worker.
- The dashboard has no passwords, sessions or login routes. Cloudflare Access
  gates the hostname and the app verifies the signed JWT against the team JWKS
  on every request; misconfiguration fails closed (403/503).
- `runs.gpx` holds raw GPX (up to ~160 KB/row). Never `SELECT *`; only the run
  detail page reads that column.
- Ownership stays with you: one D1 database in your Cloudflare account, plain
  SQLite, exportable at any time. See [`SETUP.md`](SETUP.md) for backup and
  exit notes.

## Project layout

```
apps/runs-dashboard/   dashboard + D1 queries + Access verification + PWA
apps/fitotrack-ingest/ FitoTrack GPX ingest Worker
migrations/runs/       append-only SQLite schema
scripts/               setup, deploy, updates and the interactive wizard
infra/                 Cloudflare Access as Terraform (optional)
packages/              local scaffold tooling
docs/                  README hero image
```

## Development

From the repo root:

```sh
pnpm install
pnpm run setup --local-only
pnpm run dev                # dashboard at http://localhost:5173
pnpm run check              # svelte-check
pnpm run test               # unit + Vitest Browser Mode tests
pnpm run test:e2e           # Playwright E2E against a mock-mode dev server
pnpm run build              # adapter build
```

`pnpm run test:e2e` requires `MOCK_DATA=1` and empty `ACCESS_*` values in
`apps/runs-dashboard/.dev.vars`; install Chromium once with
`pnpm --filter runs-dashboard exec playwright install chromium`. Local dev uses
a fixed `dev@localhost` identity and bypasses Access.

See [`apps/runs-dashboard/AGENTS.md`](apps/runs-dashboard/AGENTS.md) and
[`apps/fitotrack-ingest/AGENTS.md`](apps/fitotrack-ingest/AGENTS.md) for
architecture notes and contributor conventions.

## Using an agent

See [`packages/create-runs-tracker/template-base/AGENT_PROMPT.md`](packages/create-runs-tracker/template-base/AGENT_PROMPT.md)
for a copy-paste prompt that walks a coding agent through installing and
verifying the project.

## Stack

- **Database:** Cloudflare D1 (SQLite), one database `runs`.
- **Apps:** Cloudflare Workers; SvelteKit + Svelte 5 for the dashboard.
- **Auth:** Cloudflare Access (Zero Trust) for the dashboard; a URL token for
  ingest.
- **Migrations:** plain numbered SQL files, applied with
  `wrangler d1 migrations apply`.
- **Tooling:** pnpm workspace + Vite+ (`vp`), wrangler per app.

## License

MIT - see [LICENSE](LICENSE).
