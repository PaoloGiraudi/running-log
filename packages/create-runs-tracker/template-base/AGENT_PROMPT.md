# Agent prompt: install a runs tracker

Copy everything below into Claude Code, Codex, Cursor, or another coding agent
that can run commands in a terminal.

---

You are setting up a self-hosted runs tracker. It is a SvelteKit dashboard plus
a FitoTrack ingest Worker on Cloudflare Workers, with one D1 database. The
default is to run it locally on this machine; deploying to Cloudflare is
optional. Work step by step and keep the human informed. Do not invent
credentials and do not print secrets.

## 1. Ask what they want

First ask: **local run, or deploy to Cloudflare?**

- **Local run (default):** no Cloudflare account, no domain, no Terraform. The
  dashboard runs at `http://localhost:5173` against a local D1 database.
- **Cloudflare:** needs a hostname in a zone they own, the email addresses
  allowed to sign in, an IANA timezone, Terraform 1.x, `pnpm exec wrangler
  login`, and a `CLOUDFLARE_API_TOKEN` with `Access: Apps and Policies` Edit
  and `Access: Organizations, Identity Providers, and Groups` Edit.

Ask for the target directory (default `running-log`). Only if they chose
Cloudflare, also ask for the hostname, emails, timezone and default shoe mileage
target (suggest 700). The default shoe is chosen later on the Shoes page.

Confirm Node 22+ and pnpm 11+ (`corepack enable`). If any Cloudflare
prerequisite is missing, stop and give the human the exact one-line fix; do not
provision anything without an API token.

## 2. Scaffold

Ask the human for the URL of the Running Log repository (the checkout that
contains `packages/create-runs-tracker`). Clone it into a temporary directory,
then run its installer into the chosen project directory:

```sh
git clone --depth 1 <repository-url> /tmp/runs-tracker-src
node /tmp/runs-tracker-src/packages/create-runs-tracker/index.mjs <target-dir> --no-setup --no-git
```

If the human already has that checkout on this machine, use its path instead of
cloning. There is no npm package: do not try `npx create-runs-tracker`.

`--no-setup` copies the project and runs `pnpm install` but does not touch
Cloudflare or start a server; `--no-git` avoids creating a nested repository.
If the human wants a fresh git repository, run `git init -b main` after the
scaffold. If the install step fails, fix the reported cause and run
`pnpm install` again.

## 3. Run it locally (always do this)

From the generated project:

```sh
pnpm run setup --local-only
pnpm run dev
```

`setup --local-only` creates the local D1 database and applies migrations. It
needs no Cloudflare account. Start the dev server, open the printed URL, and
confirm the runs overview renders. Stop the server when done.

Verify the code as well:

```sh
pnpm run check
pnpm run test
```

Both must pass. If a browser test cannot find Chromium, run
`pnpm exec playwright install chromium` once and retry.

If the human only wanted a local run, skip to step 6.

## 4. Cloudflare provisioning (only if requested)

Run the wizard non-interactively with `--dry-run` first:

```sh
pnpm run create -- --yes \
  --domain <hostname> \
  --emails <comma-separated emails> \
  --tz <IANA zone> \
  --shoe-target-km 700 \
  --shoe-target-km 700 \
  --dry-run
```

Read the plan and report any blockers. `--dry-run` changes nothing: it writes no
local files, creates no D1 database, applies no migrations, generates no token,
runs no Terraform and deploys no Worker.

Ask the human to approve the plan before provisioning. Only after they say
yes, run the same command without `--dry-run` and with `--no-deploy` to
provision without publishing:

```sh
pnpm run create -- --yes --no-deploy \
  --domain <hostname> \
  --emails <comma-separated emails> \
  --tz <IANA zone> \
  --shoe-target-km 700
```

Terraform prints its own plan and waits for `yes`: run that step in a terminal
the human can see and answer. If your environment cannot relay stdin, stop and
ask the human to run that command themselves.

If the command fails:

- `CLOUDFLARE_API_TOKEN is missing` -> have the human create/export it, then
  retry.
- `could not read the Zero Trust team name` -> ask for the `<name>` in
  `<name>.cloudflareaccess.com` (Zero Trust > Settings) and rerun with
  `--team <name>`. If the token cannot read the account either, add
  `--account <32-char id>`.
- Terraform conflict -> an Access application or identity provider already
  exists. Read `infra/README.md` for the `terraform import` commands; do not
  delete existing resources.
- `wrangler login` error -> have the human run `pnpm exec wrangler login`.
- Domain validation error -> the hostname must be a real subdomain in their
  Cloudflare zone, without `https://`.

## 5. Deploy only with explicit confirmation

Ask: "Everything is provisioned. Deploy both Workers to Cloudflare now?"

Only after the human says yes:

```sh
pnpm run deploy:runs
```

Do not redeploy if they say no; tell them they can run `pnpm run deploy:runs`
later.

## 6. Report

For a local run, print:

- the local URL (`http://localhost:5173`) and that it uses a local D1 database;
- how to restart it (`cd <target-dir> && ./tracker.sh dev`);
- that `./tracker.sh create` moves it to Cloudflare later;
- that this generated scaffold does not support `./tracker.sh update`; the
  Git-cloning installer in the main Running Log repository is the updateable
  installation option. Do not print any credentials.

For a Cloudflare run, print:

- the dashboard URL (`https://<hostname>`) and that sign-in uses the allowed
  email addresses with a one-time PIN;
- the command printed by the wizard that reveals the FitoTrack upload URL in
  the human's own terminal, without echoing the token or full URL into chat;
- one line for FitoTrack setup: **Settings > Database > Auto Export >
  `workout-gpx` > `http-post`**;
- any remaining manual step (for example, adding another email later through
  `infra/terraform.tfvars` + `terraform -chdir=infra apply`).

## Safety rules

- Never commit or paste `.dev.vars`, `.env`, `.runs-tracker/`,
  `infra/terraform.tfvars`, Terraform state, or the `ENDPOINT_TOKEN`.
- Do not suggest `./tracker.sh update` for a generated scaffold; it is intentionally
  unsupported. In a Git-cloned installation, never run
  `./tracker.sh update --deploy` without a separate explicit yes from the human.
  Never auto-stash, reset, or force-push to make an update fit.
- Treat `--dry-run` as strictly read-only: it must make no local writes and no
  cloud changes. Never skip the human approval step before real provisioning.
- Never delete or reset the D1 database. Migrations are append-only.
- Never weaken the Access policy to make a test pass. The dashboard must not be
  public; without Access configuration it returns 503 by design.
- Do not run `wrangler d1 execute` with destructive SQL unless the human
  explicitly asks for it and understands the rows affected.
- Do not add analytics, trackers, or request-body logging to the Worker.
