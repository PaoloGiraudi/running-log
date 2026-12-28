# create-runs-tracker

Scaffold and run a self-hosted runs tracker on Cloudflare Workers + D1.

This is a workspace tool, not an npm package. The entry point is the root
[`install.sh`](../../install.sh):

```sh
./install.sh              # local app: copy, install, local D1, pnpm run dev
./install.sh --cloud      # Cloudflare provisioning wizard
./install.sh --no-run     # prepare the local project without starting it
```

With no flags it asks local vs Cloudflare, then either demo fixtures or the
Cloudflare hostname, emails and timezone. Flags skip the questions.

Direct invocation from the repo root, when you need flags:

```sh
node packages/create-runs-tracker/index.mjs my-runs
node packages/create-runs-tracker/index.mjs my-runs --cloud
node packages/create-runs-tracker/index.mjs --print-prompt
```

The installer copies a standalone project (dashboard, FitoTrack ingest Worker,
schema, setup scripts, Access Terraform), installs dependencies, and either
runs it locally or provisions Cloudflare Access and deploys. See the generated
project's `README.md` and `SETUP.md`. Generated projects are snapshots and do
not support `./tracker.sh update`; use the root curl installer for a Git-cloned
installation that can follow releases.

## Development

The template is generated from this repository so there is one source of truth:

```sh
node packages/create-runs-tracker/scripts/sync-template.mjs
node packages/create-runs-tracker/index.mjs /tmp/runs-test --no-setup --no-install
```

`index.mjs` rebuilds a missing `template/` automatically. The template ships
neutral `wrangler.template.*` files with empty placeholders that
`pnpm run setup` fills in. The generated catalog is pinned to the toolchain
versions this repository verifies.
