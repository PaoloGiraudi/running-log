# Setup

How to run the runs stack: a SvelteKit dashboard and a FitoTrack ingest Worker,
sharing one Cloudflare D1 database.

Authentication is **Cloudflare Access** - this project contains no passwords,
sessions or login routes. Access requires the dashboard on a custom domain in a
Cloudflare zone you own; `*.workers.dev` cannot be protected by Access.

## Prerequisites (one-time)

- Node 22+ and pnpm 11+ (`corepack enable`).
- A Cloudflare account with a zone (a domain you own) added.
- **Zero Trust enabled** on the account: dashboard > Zero Trust > Enable
  Access. This step is manual because it creates the organization the API
  needs, and it asks for payment details even though the free plan is $0 (up to
  50 users). Everything after it is scripted.
- Terraform 1.x installed (`pnpm run setup` shells out to it for the Access
  resources).
- `pnpm exec wrangler login` once per machine.
- A Cloudflare API token with `Access: Apps and Policies` Edit and
  `Access: Organizations, Identity Providers, and Groups` Edit - use the
  pre-filled link in [`infra/README.md`](infra/README.md). A 1-day TTL is
  enough; revoke it after setup.

## Install

The interactive way, in a fresh project:

```sh
pnpm install
pnpm run create
```

It asks for the dashboard domain, the Access allow list, and the display
timezone, then prints the complete resource plan. After you confirm, it runs
the whole pipeline: the D1 database + migrations, the
ingest token, `terraform init` + `terraform apply` for the Access application
(you review the plan), and the vars wiring. At the end it prints the full
FitoTrack URL and offers to deploy both Workers.

```sh
pnpm run create -- --dry-run
```

prints the same complete plan and **makes no changes**: no local files, no D1
database, no migrations, no ingest token, no Terraform/Access resources, and
no Worker deploy. It uses read-only checks where credentials are available and
reports any preflight blockers. The plan is always shown before real
mutations. Use `pnpm run create -- --no-deploy` to provision without
publishing, then `pnpm run deploy:runs` later; `pnpm run deploy:runs --
--dry-run` prints the deploy plan only. Use `pnpm run setup -- --dry-run` for
the same read-only plan without prompts (`--local-only --dry-run` plans just
the local setup).

The direct way, no prompts:

```sh
pnpm run setup --dry-run \
  --domain runs.example.com --emails you@example.com [--tz UTC] \
  [--shoe-target-km 700]
CLOUDFLARE_API_TOKEN=... pnpm run setup \
  --domain runs.example.com --emails you@example.com [--tz UTC] \
  [--shoe-target-km 700]
```

The first command only prints the plan; the second applies it after you have
reviewed it.

`--domain` is the hostname the dashboard will be served on (a hostname in a zone
on your account; the deploy step creates the DNS record and certificate).
`--emails` is the whole Access allow list. `--tz` / `--shoe-target-km` set the
ingest display timezone and the dashboard's initial default shoe target (each
pair can still override the target on the Shoes page). The command is idempotent
and does, in order:

1. finds or creates the `runs` D1 database and writes its id into both Worker
   configs;
2. applies `migrations/runs` to the local and remote database;
3. generates the ingest `ENDPOINT_TOKEN` (never overwriting an existing one
   without `--force`) into `apps/fitotrack-ingest/.dev.vars`;
4. writes `infra/terraform.tfvars` from the flags;
5. runs `terraform init` + `terraform apply` - **you review the plan**: it
   creates the one-time-PIN identity provider, the Access application for your
   domain, and the allow policy for your emails;
6. wires the team domain + AUD outputs into
   `apps/runs-dashboard/wrangler.jsonc`;
7. prints the FitoTrack Auto Export URL.

Declining the Terraform plan aborts cleanly: nothing is provisioned or deployed,
and re-running the same command retries. On re-runs Terraform reports no changes
and setup just verifies the wiring.

## Deploy

```sh
pnpm run deploy:runs
```

Deploys the ingest Worker, pushes its `ENDPOINT_TOKEN` secret, then builds and
deploys the dashboard. Open `https://runs.example.com`: you get the Access
one-time-PIN screen, then the dashboard.

Until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set (step 6 above), the deployed
dashboard answers **503** with an explicit message. It never falls open: a
missing token is a 403, and an unconfigured Access is a 503. The Access JWT is
verified against the team's JWKS on every request, independent of Access itself.

## Local development

```sh
pnpm run setup --local-only   # creates the local D1 db and applies migrations
pnpm run dev
```

`--local-only` skips every Cloudflare API call, so this works offline.

Local dev bypasses Access with a fixed `dev@localhost` identity (see
`src/lib/server/access.ts`). Because `wrangler.jsonc` carries the production
`ACCESS_*` vars, `pnpm run setup` creates `apps/runs-dashboard/.dev.vars`
(gitignored) with empty overrides.

The first page load creates your `settings` row; its timezone seeds from
Cloudflare geolocation in production, its shoe target seeds from the
deployment's `DEFAULT_SHOE_TARGET_KM` var (700 by default), and both are
editable at `/settings`.

Add `MOCK_DATA=1` to that `.dev.vars` to serve deterministic mock runs for UI
work; otherwise the local D1 database is used (initially empty). In mock mode
the run editor works in memory: edits show immediately and reset when the dev
server restarts.

## Customizing Access

- **Add someone**: add their email to `allowed_emails` in
  `infra/terraform.tfvars` (regenerate it by re-running setup with `--emails`),
  then `terraform -chdir=infra apply`. The policy update is live immediately;
  no redeploy needed.
- **A different login method**: swap in Google/GitHub by adding an identity
  provider and its ID to `allowed_idps`; see the notes in `infra/README.md`.
- **Existing resources**: if the app or the identity provider already exists
  (for example, created in the dashboard), `apply` fails with a conflict. Adopt
  it with `terraform import`; the exact commands are in `infra/README.md`.

### No Terraform: the API script

`scripts/access-setup.mjs` provisions the same IdP + application + policy
through the Cloudflare API and writes the same two vars:

```sh
CLOUDFLARE_API_TOKEN=... pnpm run access:setup -- --emails you@example.com
pnpm run deploy:runs
```

### No Terraform, no scripts: the dashboard

1. Zero Trust > Access > Applications > Add > Self-hosted:
   - Domain: `runs.example.com`
   - Policy: allow the email address(es) that should see the data
   - Login method: one-time PIN is enough; SSO/MFA works too
2. Copy the Audience (AUD) tag, then run
   `pnpm run setup --access-team <team>.cloudflareaccess.com --access-aud <AUD>`
   and deploy.

## Connect FitoTrack

`pnpm run setup` prints the endpoint and the ingest token:

```
https://fitotrack-ingest.<your-subdomain>.workers.dev/fitotrack/<ENDPOINT_TOKEN>
```

In FitoTrack: Settings > Database > Auto Export > `workout-gpx` > `http-post`,
paste that URL. The token in the path is the only credential - treat the URL
like a password. Rotate it with `pnpm run setup --force` and redeploy.

Mark a pair as **Default shoe for new runs** on the dashboard's Shoes page if
you want new ingest runs assigned to it automatically. Leave no default and
pick a shoe per run in the dashboard.

Runs with no GPX to export (treadmill, gym, a lost race file): log them from the
dashboard's runs page ("Log run") - distance, duration, local wall time,
optional shoe, tags and cumulative splits. They are stored as
`source='manual'` and never collide with the ingest path.

## Updating

Standalone installs clone the public repository so updates keep ordinary Git
history. Setup renders the real Wrangler configs as gitignored files from the
tracked `wrangler.template.*` files and keeps deployment choices in
`.runs-tracker/config.json`; this lets code updates fast-forward without
touching your database, domain, Access settings, or secrets.

```sh
./tracker.sh update --check
./tracker.sh update
./tracker.sh update --deploy
```

`./tracker.sh update` stops if tracked files have local changes or if local
commits would prevent a fast-forward. It never stashes, resets, or overwrites
work. Without `--deploy` it only updates local code and local migrations;
deployed Workers and remote D1 are untouched. With `--deploy`, review the
prompt and back up D1 first if the release includes schema changes:

```sh
pnpm exec wrangler d1 export runs --remote --output runs-backup.sql
```

The CLI refreshes an update notice at most once per day. Disable background
checks with `RUNS_TRACKER_NO_UPDATE_CHECK=1`.

## Backup and exit

`wrangler d1 export runs --remote --output runs.sql` is the whole database
(including GPX). D1 Time Travel keeps 30 days of point-in-time restores. There
is no lock-in: the schema is plain SQLite.

## Data notes

- GPS traces and training history are sensitive. Keep the Access policy narrow,
  do not add analytics, and do not log request bodies (GPX) in the Worker.
- `runs.gpx` holds raw GPX (up to ~160 KB/row). Never `SELECT *`; only the run
  detail page reads that column.
