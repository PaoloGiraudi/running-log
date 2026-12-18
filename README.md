# Running Log

A self-hosted running dashboard on Cloudflare's free plan. It holds your runs,
shoes, personal bests, GPS traces and weekly mileage; FitoTrack on your phone
uploads new runs automatically.

- **Dashboard** - SvelteKit on Cloudflare Workers, D1 for data, installable PWA.
- **Ingest** - a small Worker that accepts FitoTrack's GPX auto-export.
- **Sign-in** - Cloudflare Access (one-time PIN by default). No passwords in
  this codebase, no third-party analytics, no public data.
- **Ownership** - one D1 database in your Cloudflare account. Export it with
  `wrangler d1 export` whenever you like; the schema is plain SQLite.

## Quick start

One command installs a local copy (no Cloudflare account needed):

```sh
curl -fsSL https://raw.githubusercontent.com/OWNER/running-log/main/install.sh | sh
```

Replace `OWNER` with the GitHub account hosting the repository once published.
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
`apps/runs-dashboard/.dev.vars` serves synthetic demo fixtures instead.

When you want it on the internet, deploy it:

```sh
pnpm run create
```

The wizard asks for the dashboard hostname, the email addresses allowed to
sign in, and your timezone. Pick a default shoe later with the checkbox on the
Shoes page. It then shows a complete plan of what will be created or reused.
After you confirm, it creates
the D1 database, applies migrations, generates the ingest token, provisions
Cloudflare Access through Terraform, and offers to deploy both Workers. At the
end it prints the FitoTrack upload URL.

Preview the whole Cloudflare user flow without changing anything:

```sh
pnpm run create -- --dry-run
```

The dry run is read-only: it renders configs only in memory, checks account,
zone, D1 and Access where credentials permit, and never writes local files,
creates cloud resources, runs migrations, or deploys Workers. Use
`--no-deploy` on a real run to provision everything but skip publishing the
Workers until later.

Non-interactive Cloudflare setup:

```sh
export CLOUDFLARE_API_TOKEN=...       # Access: Apps and Policies Edit
pnpm run create -- --yes \
  --domain runs.example.com --emails you@example.com --tz UTC
```

## Prerequisites

- Node 22+ (24 recommended) and pnpm 11+ (`corepack enable`).
- A Cloudflare account with a domain (zone) added, for Cloudflare mode.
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

## After setup

```sh
./tracker dev       # local dashboard (local D1)
./tracker setup --local-only
./tracker deploy    # explicit deploy of both Workers
pnpm run check      # svelte-check
pnpm run test       # unit + browser tests
pnpm exec playwright install chromium   # once, for the browser tests
```

### Updates

A Git-cloned installation can check for a newer release and fast-forward the
code. The updater refuses to run if you have tracked local changes or local
commits that would be overwritten; it never stashes or resets work.

```sh
./tracker update --check    # check GitHub without changing anything
./tracker update            # review, then update local code
./tracker update --deploy   # update local code, apply remote migrations, deploy
```

Updating local code does not deploy Workers or touch Cloudflare. `--deploy` is
a separate, explicit step. The tracker command shows a cached update notice
when a newer release is known; set `RUNS_TRACKER_NO_UPDATE_CHECK=1` to disable
the background check.

Connect FitoTrack once: **Settings > Database > Auto Export > `workout-gpx` >
`http-post`** and paste the URL printed by the wizard:

```
https://fitotrack-ingest.<your-subdomain>.workers.dev/fitotrack/<ENDPOINT_TOKEN>
```

The token in the path is the only credential - treat it like a password. Rotate
it with `pnpm run setup --force` and redeploy.

## Manual setup

If you prefer to run each step yourself, see [`SETUP.md`](SETUP.md). The short
version:

```sh
pnpm install
pnpm run create -- --dry-run   # print the complete plan, change nothing
pnpm run create                # confirm the plan and provision resources
pnpm run deploy:runs -- --dry-run   # inspect the deploy plan, upload nothing
pnpm run deploy:runs           # publish when ready
```

## Using an agent

See [`packages/create-runs-tracker/template-base/AGENT_PROMPT.md`](packages/create-runs-tracker/template-base/AGENT_PROMPT.md)
for a copy-paste prompt that walks a coding agent through installing and
verifying the project.

## Layout

```
apps/runs-dashboard/   dashboard + D1 queries + Access verification
apps/fitotrack-ingest/ FitoTrack GPX ingest Worker
migrations/runs/       append-only SQLite schema
scripts/               setup, deploy, updates and the interactive wizard
infra/                 Cloudflare Access as Terraform (optional)
packages/              local scaffold tooling
```

## Stack

- **Database:** Cloudflare D1 (SQLite), one database `runs`.
- **Apps:** Cloudflare Workers; SvelteKit + Svelte 5 for the dashboard.
- **Auth:** Cloudflare Access (Zero Trust) for the dashboard; a URL token for
  ingest.
- **Migrations:** plain numbered SQL files, applied with
  `wrangler d1 migrations apply`.
- **Tooling:** pnpm workspace + Vite+ (`vp`), wrangler per app.

## Data notes

- GPS traces and training history are sensitive. Keep the Access policy narrow,
  do not add analytics, and do not log request bodies (GPX) in the Worker.
- `runs.gpx` holds raw GPX (up to ~160 KB/row). Never `SELECT *`; only the run
  detail page reads that column.
- See [`SETUP.md`](SETUP.md) for Cloudflare setup, updates, backup and data
  notes.
