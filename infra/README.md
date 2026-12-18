# Access as code

This is the whole Cloudflare Access setup for the dashboard: the one-time-PIN
identity provider, the application, and the allow policy. No clicking.

It does **not** create the Zero Trust organization. That is a one-time dashboard
action (Zero Trust > Enable Access) and asks for payment details even on the
free plan. Everything after that is here.

## Prerequisite

A Cloudflare API token from
<https://dash.cloudflare.com/profile/api-tokens> (Create Custom Token), scoped
to the account, with `Access: Apps and Policies` **Edit** and
`Access: Organizations, Identity Providers, and Groups` **Edit**.

Use this pre-filled link, which selects both permissions for you:

```
https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22access%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22access_acct%22%2C%22type%22%3A%22edit%22%7D%5D&accountId=%2A&zoneId=all&name=Access%20Management%20Token
```

On the form, set **Account Resources** to Include > your account and a short
**TTL** (1 day is enough), then Create. The short keys are `access` (apps and
policies) and `access_acct` (organizations, identity providers, groups); those
are the same two permissions, just the URL form of them.

```sh
export CLOUDFLARE_API_TOKEN=...
```

Terraform reads that variable itself, so the token is never written to
`terraform.tfvars` or to state. Set a short expiry: once applied, the token can
be revoked.

## Apply

The repo-root setup command does all of this: it writes
`terraform.tfvars` from `--domain/--team/--account/--emails`, runs
`terraform init` + `terraform apply`, and wires the outputs into the Worker
config:

```sh
CLOUDFLARE_API_TOKEN=... pnpm run setup \
  --domain runs.example.com --emails you@example.com
```

By hand (customizing, or provisioning without the rest of setup):

```sh
cd infra
cp terraform.tfvars.example terraform.tfvars   # fill in account, domain, team, emails
terraform init
terraform plan
terraform apply
```

Then feed the outputs to setup (which writes them into
`apps/runs-dashboard/wrangler.jsonc`):

```sh
pnpm run setup \
  --access-team "$(terraform -chdir=infra output -raw team_domain)" \
  --access-aud  "$(terraform -chdir=infra output -raw access_aud)"
pnpm deploy:runs-dashboard
```

Until those two values are set the Worker returns **503**. It never falls open:
once set, a request without a valid Access JWT is a 403.

## Notes

- **PWA installability:** only the manifest and its icons are deliberately
  **public** (Bypass policy, one small app per path). Chrome's installability
  check fetches them outside the page's session and treats the Access login
  redirect as "no manifest". The service worker, app bundles, favicon and
  robots.txt stay behind the allow policy because the authenticated page fetches
  them with the Access session. Every HTML page and data route stays behind the
  allow policy because Access matches the most specific path. Cloudflare still
  flags any bypass policy as critical; this is the minimum surface needed for
  installation.
- **Existing resources:** if the app or the identity provider already exists
  (for example, created in the dashboard), `apply` fails with a conflict.
  Adopt it instead of recreating:
  `terraform import cloudflare_zero_trust_access_application.dashboard <app_id>`
  or `terraform import cloudflare_zero_trust_access_identity_provider.one_time_pin <account_id>/<idp_id>`.
- **Login UX:** with only the one-time-PIN provider and
  `auto_redirect_to_identity`, visitors go straight to the email form. Swap in
  Google/GitHub by adding an identity provider and its ID to `allowed_idps`.
- **Scripts and agents:** a browser gets the Access login page; a script gets a
  redirect or 403. Add a service token and a `Service Auth` policy when the MCP
  server needs to call the dashboard.
- **Template default:** this directory is opt-in. Without `terraform apply` the
  dashboard has no Access configuration and refuses to serve (503) rather than
  serving personal data.
