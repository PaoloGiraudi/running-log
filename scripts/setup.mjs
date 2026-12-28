#!/usr/bin/env node
// One-shot, idempotent setup for the runs stack.
//
//   pnpm run setup                 # create/attach D1, migrate, write dev vars
//   pnpm run setup --local-only    # skip every Cloudflare API call (offline dev)
//   pnpm run setup --dry-run       # read-only plan: print every change, make none
//   pnpm run setup --force         # regenerate the ingest token
//   pnpm run setup --access-team myteam.cloudflareaccess.com --access-aud <AUD>
//   pnpm run setup --domain runs.example.com --emails you@example.com
//
// With --dry-run no files are written, no D1 database is created, no
// migrations are applied, no Terraform runs, and no deploy happens. Read-only
// discovery still runs when credentials are available so the plan is accurate.
//
// What it does, in order (without --dry-run):
//   1. checks for wrangler and (best effort) a logged-in account;
//   2. finds or creates the `runs` D1 database;
//   3. with --emails: writes infra/terraform.tfvars, runs `terraform init`
//      and `terraform apply` (the Access IdP, application and allow policy),
//      and wires the team domain + AUD outputs into the dashboard config;
//   4. writes the D1 id into both Worker configs;
//   5. applies migrations/runs to the local (and, if logged in, remote) D1;
//   6. generates ENDPOINT_TOKEN for the ingest Worker (never overwriting an
//      existing value unless --force);
//   7. writes the Access team domain / AUD into the dashboard config when
//      passed as flags, and prints the steps that need the dashboard.
//
// Authentication is Cloudflare Access, not this app: there is no password,
// session or setup wizard to seed. `vp dev` needs none of it (dev bypass).

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { yellow } from "./lib/ansi.mjs";
import { prepareConfigs, syncConfigState, usesLocalConfig } from "./lib/config.mjs";
import { createPlan, renderPlan } from "./lib/plan.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const DASHBOARD = path.join(ROOT, "apps", "runs-dashboard");
const INGEST = path.join(ROOT, "apps", "fitotrack-ingest");

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const dbName = value("--name", "runs");
const localOnly = has("--local-only");
const dryRun = has("--dry-run");
const force = has("--force");
// --quiet: skip the final "next steps" summary (the create wizard prints its
// own plain-English one; only the per-step progress lines remain).
const quiet = has("--quiet");
const accessTeam = value("--access-team", "");
const accessAud = value("--access-aud", "");
// --emails (+ optionally --domain) turns on the Terraform Access step: it
// provisions the one-time-PIN IdP, the Access application and the allow
// policy, then wires the outputs into the dashboard config. Without --emails
// setup never touches Access.
const domain = value("--domain", "");
const emails = value("--emails", "")
  .split(",")
  .map((e) => e.trim())
  .filter(Boolean);
const team = value("--team", "");
const accountIdFlag = value("--account", "");
// Per-deployment ingest config, written into apps/fitotrack-ingest/wrangler.toml.
const tz = value("--tz", "");
// Default shoe replacement target (km), written into the dashboard config.
const shoeTargetKm = value("--shoe-target-km", "");

if (
  shoeTargetKm &&
  (!/^\d+$/.test(shoeTargetKm) || Number(shoeTargetKm) < 50 || Number(shoeTargetKm) > 5000)
) {
  console.error(yellow("Invalid --shoe-target-km. Use a whole number of km between 50 and 5000."));
  process.exit(1);
}

if (has("--help") || has("-h")) {
  console.log(`usage: pnpm run setup [--name runs] [--local-only] [--dry-run] [--force]
                        [--access-team <team>.cloudflareaccess.com] [--access-aud <AUD>]
                        [--domain runs.example.com] [--emails you@example.com[,more...]]
                        [--team <zero-trust-team>] [--account <account-id>]
                        [--tz UTC] [--shoe-target-km 700]

  --dry-run prints the complete plan without writing files, creating D1,
          migrating, running Terraform, or deploying anything.
  --emails provisions Cloudflare Access through Terraform (infra/): it
          writes infra/terraform.tfvars, runs terraform init + apply (you
          review the plan), and wires the team domain + AUD into
          apps/runs-dashboard/wrangler.jsonc. --domain defaults to the
          dashboard route in wrangler.jsonc; --team is auto-detected from
          the Zero Trust organization when CLOUDFLARE_API_TOKEN can read it.
  --access-team/--access-aud wire pre-existing Access values instead.
  --tz patches the ingest Worker's DISPLAY_TZ var in the rendered
          apps/fitotrack-ingest/wrangler.toml (for generated run titles).
  --shoe-target-km patches the dashboard's DEFAULT_SHOE_TARGET_KM var, the
          initial default replacement mileage for shoes (each pair can still
          override it on the Shoes page). Omitted flags leave files alone.`);
  process.exit(0);
}

if (dryRun) {
  const plan = await createPlan({
    root: ROOT,
    localOnly,
    domain,
    emails,
    team,
    account: accountIdFlag,
    timezone: tz,
    shoeTargetKm,
    dbName,
    force,
    planOnly: true,
    deploy: "skip",
  });
  console.log(renderPlan(plan));
  process.exit(0);
}

// Standalone installs render gitignored Wrangler configs from tracked
// templates. Older checkouts without templates keep their existing behavior.
// Done after --help/--dry-run so asking for usage or a plan writes nothing.
prepareConfigs(ROOT);

const log = (msg) => console.log(msg);
const warn = (msg) => console.warn(yellow(`! ${msg}`));

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd ?? ROOT,
    encoding: "utf8",
    input: options.input,
    // "inherit" for interactive steps (terraform shows its plan and waits).
    stdio: options.inherit ? "inherit" : "pipe",
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

function wrangler(commandArgs, options = {}) {
  return run("pnpm", ["exec", "wrangler", ...commandArgs], options);
}

// ---------------------------------------------------------------------------
// 1. Toolchain + account
// ---------------------------------------------------------------------------

const version = wrangler(["--version"]);
if (!version.ok) {
  warn("wrangler is not available. Run `pnpm install` from the repo root first.");
  process.exit(1);
}

let remote = false;
let whoamiOut = "";
if (localOnly) {
  log("· --local-only: skipping Cloudflare account steps");
} else {
  const who = wrangler(["whoami"]);
  whoamiOut = who.stdout ?? "";
  if (who.ok) {
    remote = true;
  } else {
    warn("not logged in to Cloudflare (or no network); continuing in local-only mode.");
    warn("run `pnpm exec wrangler login`, then `pnpm run setup` again to attach the real D1 id.");
  }
}

// ---------------------------------------------------------------------------
// 2. Find or create the D1 database
// ---------------------------------------------------------------------------

let databaseId = null;

if (remote) {
  const list = wrangler(["d1", "list", "--json"]);
  let databases = [];
  if (list.ok) {
    try {
      databases = JSON.parse(list.stdout);
    } catch {
      databases = [];
    }
  } else {
    warn(`could not list D1 databases: ${list.stderr.trim().split("\n")[0]}`);
  }

  const existing = databases.find((d) => d.name === dbName);
  if (existing) {
    databaseId = existing.uuid;
    log(`· D1 database "${dbName}" already exists (${databaseId})`);
  } else {
    log(`· creating D1 database "${dbName}"...`);
    const created = wrangler(["d1", "create", dbName]);
    const match = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(
      created.stdout + created.stderr,
    );
    if (!created.ok || !match) {
      warn(`could not create D1 database "${dbName}": ${created.stderr.trim()}`);
      process.exit(1);
    }
    databaseId = match[0];
    log(`· created D1 database "${dbName}" (${databaseId})`);
  }
}

// ---------------------------------------------------------------------------
// 2.5 Cloudflare Access via Terraform (--emails)
// ---------------------------------------------------------------------------

// Provision the Access IdP, application and allow policy, then feed the
// outputs into the same vars the --access-team/--access-aud flags would set.
// Everything lives in infra/ as code; this step only generates tfvars and
// shells out. `terraform apply` keeps its interactive plan approval: that is
// the safety gate for creating real cloud resources.
const dashboardConfig = path.join(DASHBOARD, "wrangler.jsonc");
let resolvedAccessTeam = accessTeam;
let resolvedAccessAud = accessAud;

if (remote && emails.length > 0) {
  const cfToken = process.env.CLOUDFLARE_API_TOKEN ?? "";
  if (!cfToken) {
    warn("CLOUDFLARE_API_TOKEN is not set, but --emails asks for the Access setup.");
    warn("Create one with the pre-filled link in infra/README.md (short TTL is fine), then:");
    warn(`  CLOUDFLARE_API_TOKEN=... pnpm run setup --emails ${emails.join(",")}`);
    process.exit(1);
  }
  if (!run("terraform", ["version"]).ok) {
    warn("terraform is not installed (or not on PATH), but --emails asks for the Access setup.");
    warn("Install it from https://developer.hashicorp.com/terraform/install and re-run setup.");
    process.exit(1);
  }

  // The dashboard hostname: explicit flag, or the custom domain already in
  // the Worker config (the sensible default for re-runs).
  const configText = fs.readFileSync(dashboardConfig, "utf8");
  const appDomain = domain || /"pattern":\s*"([^"]+)"/.exec(configText)?.[1] || "";
  if (!appDomain) {
    warn("could not determine the dashboard domain: pass --domain runs.example.com");
    process.exit(1);
  }

  const account =
    accountIdFlag ||
    process.env.CLOUDFLARE_ACCOUNT_ID ||
    /[0-9a-f]{32}/i.exec(whoamiOut)?.[0] ||
    "";
  if (!account) {
    warn("could not determine the Cloudflare account id: pass --account <id>");
    process.exit(1);
  }

  // Zero Trust team name: explicit flag, or read from the organization.
  let teamName = team.trim().replace(/\.cloudflareaccess\.com$/, "");
  if (!teamName) {
    try {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${account}/access/organizations`,
        { headers: { Authorization: `Bearer ${cfToken}` } },
      );
      const json = await res.json();
      teamName = (json?.result?.auth_domain ?? "").replace(/\.cloudflareaccess\.com$/, "");
    } catch {
      // offline or the token lacks the permission; --team is the fallback
    }
    if (!teamName) {
      warn("could not read the Zero Trust team name: pass --team <name>");
      warn("(it is the <name> in <name>.cloudflareaccess.com, Zero Trust dashboard > Settings)");
      process.exit(1);
    }
  }

  const tfvars = [
    "# Generated by `pnpm run setup` from --domain/--team/--account/--emails.",
    "# Hand edits are fine; re-running setup with --emails regenerates it.",
    `account_id = "${account}"`,
    `domain    = "${appDomain}"`,
    `team_name = "${teamName}"`,
    "",
    "# Every address here can sign in. Adding one more is a one-line change.",
    `allowed_emails = ["${emails.join('", ')}"]`,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(ROOT, "infra", "terraform.tfvars"), tfvars);
  log("· wrote infra/terraform.tfvars");

  const init = run("terraform", ["-chdir=infra", "init"], { inherit: true });
  if (!init.ok) {
    warn("terraform init failed; nothing was provisioned. Fix the above and re-run.");
    process.exit(1);
  }
  const apply = run("terraform", ["-chdir=infra", "apply"], { inherit: true });
  if (!apply.ok) {
    warn("terraform apply failed or was declined: the Access app was not (fully) created.");
    warn("nothing was deployed; fix the above and re-run the same command.");
    process.exit(1);
  }

  const teamOut = run("terraform", ["-chdir=infra", "output", "-raw", "team_domain"]);
  const audOut = run("terraform", ["-chdir=infra", "output", "-raw", "access_aud"]);
  resolvedAccessTeam = teamOut.stdout.trim();
  resolvedAccessAud = audOut.stdout.trim();
  if (!resolvedAccessTeam || !resolvedAccessAud) {
    warn("terraform applied but the team_domain/access_aud outputs are empty.");
    warn("set team_name in infra/terraform.tfvars and re-run, or use --team <name>.");
    process.exit(1);
  }
  log(`· Access provisioned: team=${resolvedAccessTeam} aud=${resolvedAccessAud.slice(0, 8)}...`);
} else if (emails.length > 0) {
  warn("--emails given without a Cloudflare login: skipping the Access setup.");
  warn("run `pnpm exec wrangler login`, then re-run setup with --emails.");
}

// ---------------------------------------------------------------------------
// 3. Write the id into both Worker configs
// ---------------------------------------------------------------------------

function patch(file, pattern, replacement) {
  const text = fs.readFileSync(file, "utf8");
  if (!pattern.test(text)) {
    warn(`no placeholder matched in ${path.relative(ROOT, file)}`);
    return;
  }
  const next = text.replace(pattern, replacement);
  if (next !== text) {
    fs.writeFileSync(file, next);
    log(`· updated ${path.relative(ROOT, file)}`);
  }
  if (usesLocalConfig(ROOT)) syncConfigState(ROOT);
}

if (databaseId) {
  patch(dashboardConfig, /"database_id":\s*"[^"]*"/, `"database_id": "${databaseId}"`);
  patch(
    path.join(INGEST, "wrangler.toml"),
    /database_id\s*=\s*"[^"]*"/,
    `database_id = "${databaseId}"`,
  );
}

// A fresh clone carries whatever domain is committed; --domain re-points it.
if (domain) {
  patch(dashboardConfig, /"pattern":\s*"[^"]*"/, `"pattern": "${domain}"`);
}

// Per-deployment ingest config. Shoes are optional D1 row ids; leaving the
// flags out never touches the file (setup is idempotent, not destructive).
const ingestConfig = path.join(INGEST, "wrangler.toml");
if (tz) patch(ingestConfig, /DISPLAY_TZ\s*=\s*"[^"]*"/, `DISPLAY_TZ = "${tz}"`);
if (shoeTargetKm) {
  patch(
    dashboardConfig,
    /"DEFAULT_SHOE_TARGET_KM":\s*"[^"]*"/,
    `"DEFAULT_SHOE_TARGET_KM": "${shoeTargetKm}"`,
  );
}

if (resolvedAccessTeam) {
  patch(
    dashboardConfig,
    /"ACCESS_TEAM_DOMAIN":\s*"[^"]*"/,
    `"ACCESS_TEAM_DOMAIN": "${resolvedAccessTeam}"`,
  );
}
if (resolvedAccessAud) {
  patch(dashboardConfig, /"ACCESS_AUD":\s*"[^"]*"/, `"ACCESS_AUD": "${resolvedAccessAud}"`);
}

// ---------------------------------------------------------------------------
// 4. Migrations
// ---------------------------------------------------------------------------

function migrate(target) {
  const result = wrangler(["d1", "migrations", "apply", dbName, target], { cwd: DASHBOARD });
  if (!result.ok) {
    warn(`migrations (${target}) failed:\n${result.stderr.trim() || result.stdout.trim()}`);
    process.exit(1);
  }
  log(`· applied migrations to ${target}`);
}

// Local first: `pnpm dev` must work even with no Cloudflare account.
migrate("--local");
if (remote) migrate("--remote");

// ---------------------------------------------------------------------------
// 5. Ingest token
// ---------------------------------------------------------------------------

const ingestVars = path.join(INGEST, ".dev.vars");

function readEnvFile(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

/** Add a missing key, keep an existing value unless --force. */
function upsertVar(file, key, val) {
  const existing = readEnvFile(file);
  const match = new RegExp(`^\\s*${key}\\s*=.*$`, "m");
  if (match.test(existing) && !force) return;
  const next = match.test(existing)
    ? existing.replace(match, `${key}=${val}`)
    : `${existing.replace(/\n*$/, "\n")}${key}=${val}\n`;
  fs.writeFileSync(file, next, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // best effort (Windows)
  }
}

upsertVar(ingestVars, "ENDPOINT_TOKEN", randomBytes(32).toString("hex"));
log(`· wrote ${path.relative(ROOT, ingestVars)} (ENDPOINT_TOKEN)`);

// The dashboard reads the production ACCESS_* vars from wrangler.jsonc in dev
// too, which would demand a Cloudflare Access JWT on localhost. Empty values in
// .dev.vars override them and enable the fixed dev identity. Only create the
// file: an existing one belongs to the developer (MOCK_DATA, other overrides).
const dashboardDevVars = path.join(DASHBOARD, ".dev.vars");
if (!fs.existsSync(dashboardDevVars)) {
  fs.writeFileSync(
    dashboardDevVars,
    "# Local dev only (gitignored). Empty values override the ACCESS_* vars in\n" +
      "# wrangler.jsonc so `vp dev` uses the fixed dev identity instead of asking\n" +
      "# Cloudflare Access for a JWT. Add MOCK_DATA=1 for fixture data.\n" +
      "ACCESS_TEAM_DOMAIN=\n" +
      "ACCESS_AUD=\n",
    { mode: 0o600 },
  );
  log(`· wrote ${path.relative(ROOT, dashboardDevVars)} (local dev identity)`);
}

const envValue = (file, key) => {
  const match = new RegExp(`^\\s*${key}\\s*=(.*)$`, "m").exec(readEnvFile(file));
  return match ? match[1].trim() : "";
};

/** Read a string variable from the JSONC wrangler config. */
const configVar = (file, key) => {
  const match = new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(readEnvFile(file));
  return match ? match[1].trim() : "";
};

/** Read the dashboard's custom-domain route from the JSONC wrangler config. */
const configVarRoute = (file) => /"pattern":\s*"([^"]+)"/.exec(readEnvFile(file))?.[1] ?? "";

const endpointToken = envValue(ingestVars, "ENDPOINT_TOKEN");

// Push the token to the deployed Worker when it already exists. Best effort:
// on a first run the Worker is not deployed yet, so this stays manual.
let pushed = false;
if (remote && endpointToken) {
  pushed = wrangler(["secret", "put", "ENDPOINT_TOKEN"], {
    cwd: INGEST,
    input: endpointToken,
  }).ok;
}

// ---------------------------------------------------------------------------
// 6. Next steps
// ---------------------------------------------------------------------------

const teamDomain = resolvedAccessTeam || configVar(dashboardConfig, "ACCESS_TEAM_DOMAIN");
const aud = resolvedAccessAud || configVar(dashboardConfig, "ACCESS_AUD");
const accessReady = Boolean(teamDomain && aud);
const appDomain = configVarRoute(dashboardConfig);

if (!quiet) {
  log(`
local development
  pnpm dev:runs-dashboard
  no login is needed locally (dev bypass); the real gate is Cloudflare Access.

deploy (dashboard + ingest Worker)
  pnpm run deploy:runs
  ${
    pushed
      ? "(ENDPOINT_TOKEN was already pushed to the ingest Worker)"
      : `also runs: cd apps/fitotrack-ingest && pnpm exec wrangler secret put ENDPOINT_TOKEN
   (deploy:runs pushes it automatically from .dev.vars)`
  }
${
  accessReady
    ? `
Cloudflare Access: configured (team=${teamDomain} aud=${aud.slice(0, 8)}...)
  after deploy: open https://${appDomain} and sign in with a one-time PIN.
`
    : `
Cloudflare Access (required before the dashboard is usable)
  Access does not cover *.workers.dev: attach a custom domain first.
  Either, in one shot:
        pnpm run setup --domain runs.example.com --emails you@example.com
  (provisions IdP + app + policy with Terraform; you review the plan)
  or wire existing values:
        pnpm run setup --access-team <team>.cloudflareaccess.com --access-aud <AUD>
  until then the deployed dashboard returns 503.
`
}
FitoTrack (Settings > Database > Auto Export > workout-gpx > http-post)
  URL: https://fitotrack-ingest.<your-subdomain>.workers.dev/fitotrack/${endpointToken}

  The token is the credential: treat that URL like a password.
`);
}

if (!remote && !localOnly && !quiet) {
  log("note: the real D1 id is not attached yet. After `wrangler login`, run");
  log("      `pnpm run setup` again; it fills it in and migrates the remote database.");
}
