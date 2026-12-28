# Running Log

A self-hosted running dashboard that lives on Cloudflare's free plan. It holds
your runs, shoes, personal bests, GPS traces and weekly mileage; FitoTrack on
your phone uploads new runs automatically.

- **Dashboard** - SvelteKit on Cloudflare Workers, D1 for data, installable PWA.
- **Ingest** - a small Worker that accepts FitoTrack's GPX auto-export.
- **Sign-in** - Cloudflare Access (one-time PIN by default). No passwords in
  this codebase, no third-party analytics, no public data.
- **Ownership** - one D1 database in your Cloudflare account. Export it with
  `wrangler d1 export` whenever you like; the schema is plain SQLite.

## Quick start

This folder is your own copy of the tracker. Run it locally:

```sh
pnpm install
pnpm run setup --local-only
pnpm run dev
```

The dashboard is at <http://localhost:5173>. No Cloudflare account is needed
for this; the local database starts empty, and `MOCK_DATA=1` in
`apps/runs-dashboard/.dev.vars` serves fixtures instead.

When you want it on the internet, deploy it:

```sh
pnpm run create
```

The wizard asks for:

1. the hostname the app will use (a domain in your Cloudflare account),
2. the email addresses allowed to sign in,
3. your timezone,
4. the default shoe mileage target (700 km unless you change it).

Pick a default shoe later with the checkbox on the Shoes page. It then prints
the full plan and, after you confirm, creates the D1 database,
applies migrations, generates the ingest token, provisions Cloudflare Access
through Terraform, and offers to deploy both Workers. At the end it prints the
FitoTrack upload URL. `pnpm run create -- --dry-run` shows the same plan and
changes nothing.

Non-interactive Cloudflare setup:

```sh
export CLOUDFLARE_API_TOKEN=...       # Access: Apps and Policies Edit
pnpm run create -- --yes \
  --domain runs.example.com --emails you@example.com --tz UTC \
  --shoe-target-km 700
```

## Prerequisites

- Node 22+ (24 recommended) and pnpm 11+ (`corepack enable`).
- A Cloudflare account with a domain (zone) added.
- **Zero Trust enabled once** in the Cloudflare dashboard (Zero Trust > Enable
  Access). This one step is manual because it creates the organization; the
  free plan is enough.
- Terraform 1.x.
- `pnpm exec wrangler login` once per machine.
- A short-lived Cloudflare API token with `Access: Apps and Policies` **Edit**
  and `Access: Organizations, Identity Providers, and Groups` **Edit**. The
  pre-filled link is in [`infra/README.md`](infra/README.md).

Cloudflare Access requires a custom domain; `*.workers.dev` cannot be protected.
That is why the dashboard asks for a hostname you own.

## After setup

```sh
./tracker.sh dev       # local dashboard (local D1)
./tracker.sh setup --local-only
./tracker.sh deploy    # explicit deploy of both Workers
pnpm run check      # svelte-check
pnpm run test       # unit + browser tests
pnpm exec playwright install chromium   # once, for the browser tests
```

### Updates

This folder is a generated scaffold: a standalone snapshot, not a clone of the
upstream release history. Its optional Git repository is for your own commits;
`git init` does not add an `origin` remote or make release updates available.
Accordingly, `./tracker.sh update` and `./tracker.sh update --check` stop with an
explanation before fetching or changing anything, and background update checks
are disabled.

For a separate installation that can follow releases, use the Git-cloning
installer:

```sh
curl -fsSL https://raw.githubusercontent.com/PaoloGiraudi/running-log/main/install.sh | sh
```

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

Copy [`AGENT_PROMPT.md`](AGENT_PROMPT.md) into Claude Code, Codex, Cursor, or
another coding agent that can run commands. It walks the agent through
scaffolding, collecting the answers, and verifying the result.

## Layout

```
apps/runs-dashboard/   dashboard + D1 queries + Access verification
apps/fitotrack-ingest/ FitoTrack GPX ingest Worker
migrations/runs/       append-only SQLite schema
scripts/               setup, deploy and the interactive wizard
infra/                 Cloudflare Access as Terraform
```
