#!/usr/bin/env node
// Setup wizard for the runs stack, sv-create style: ask a handful of questions,
// then drive scripts/setup.mjs (D1, migrations, ingest token, Terraform Access)
// and print the full FitoTrack URL at the end.
//
//   pnpm run create               # ask, show the plan, provision, offer to deploy
//   pnpm run create -- --dry-run  # ask questions, print the plan, change nothing
//
// Non-interactive (used by create-runs-tracker, and by agents):
//
//   node scripts/create.mjs --yes \
//     --domain runs.example.com --emails you@example.com \
//     --tz UTC [--shoe-target-km 700] [--team <name>] [--account <id>] \
//     [--no-deploy] [--dry-run]
//
// A dry run makes no changes at all: it renders configs only in memory, does
// read-only discovery, and prints exactly what would be created or updated.
// `--no-deploy` still provisions resources but skips publishing the Workers.

import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import fs from "node:fs";
import path from "node:path";
import { stdin as input, stdout as output } from "node:process";
import { bad, bold, cyan, dim, green, ok, red, yellow } from "./lib/ansi.mjs";
import { prepareConfigs } from "./lib/config.mjs";
import { createPlan, renderPlan } from "./lib/plan.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const DASHBOARD_CONFIG = path.join(ROOT, "apps", "runs-dashboard", "wrangler.jsonc");
const INGEST_CONFIG = path.join(ROOT, "apps", "fitotrack-ingest", "wrangler.toml");
const INGEST_VARS = path.join(ROOT, "apps", "fitotrack-ingest", ".dev.vars");

const args = process.argv.slice(2);
const flag = (name, fallback = "") => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};

const dryRun = args.includes("--dry-run");
const noDeploy = args.includes("--no-deploy");
const nonInteractive = args.includes("--yes") || args.includes("--non-interactive");
const flagDomain = flag("--domain");
const flagEmails = flag("--emails");
const flagTz = flag("--tz");
const flagShoeTargetKm = flag("--shoe-target-km");
const flagTeam = flag("--team");
const flagAccount = flag("--account");
// Render preview configs in memory; the real setup writes them only after the
// plan is shown and confirmed.
const preparedConfigs = prepareConfigs(ROOT, {}, { write: false });

const log = (m = "") => console.log(m);
const warn = (m) => console.warn(yellow(`! ${m}`));
const rule = (m) => log(dim(`── ${m} ${"─".repeat(Math.max(2, 56 - m.length))}`));
const question = (m) => cyan(`? ${m}`);

function missingFlag(name) {
  console.error(
    red(
      `Missing ${name}. With --yes, pass it on the command line, for example:\n` +
        "  node scripts/create.mjs --yes --domain runs.example.com --emails you@example.com --tz UTC",
    ),
  );
  process.exit(1);
}

// The wizard is interactive: without a terminal the prompts could never
// answer, so point scripts at the flag-driven setup instead.
if (!input.isTTY && !nonInteractive) {
  console.error(
    red(
      "This setup asks questions in your terminal - run it from an interactive shell.\n" +
        "For scripts and automation, use the no-questions version instead:\n" +
        "  pnpm run setup --domain <host> --emails <list>   (all options: SETUP.md)",
    ),
  );
  process.exit(1);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd ?? ROOT,
    encoding: "utf8",
    stdio: options.inherit ? "inherit" : "pipe",
  });
  return { ok: result.status === 0, stdout: result.stdout ?? "" };
}

function readText(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

// --- banner -------------------------------------------------------------------

log();
log(bold("Running Log setup"));
log(dim("App on Cloudflare Workers + D1, with FitoTrack ingest."));
log();
if (nonInteractive) {
  log(dim("Non-interactive: using CLI flags."));
} else {
  log(
    `Answer ${bold("4 questions")} to review the plan.${dryRun ? dim(" Dry run: no changes.") : ""}`,
  );
}
log();

// --- preflight ----------------------------------------------------------------

const initialDashboard = preparedConfigs?.dashboard ?? readText(DASHBOARD_CONFIG);
const route = /"pattern":\s*"([^"]+)"/.exec(initialDashboard)?.[1] ?? "";
const accessWired =
  /"ACCESS_TEAM_DOMAIN":\s*"[^"]+"/.test(initialDashboard) &&
  /"ACCESS_AUD":\s*"[^"]{6,}"/.test(initialDashboard);

rule("preflight");
const who = run("pnpm", ["exec", "wrangler", "whoami"]);
const account = /[0-9a-f]{32}/i.exec(who.stdout)?.[0] ?? "";
const whoMatch = /email:\s*(\S+)/i.exec(who.stdout)?.[1];
if (who.ok) {
  log(ok(`Cloudflare: logged in${whoMatch ? dim(` (${whoMatch})`) : ""}`));
} else {
  log(bad("Cloudflare: not logged in"));
  log(dim("  Run: pnpm exec wrangler login"));
  if (!dryRun) process.exit(1);
  log(dim("  Continuing with offline plan."));
}
if (who.ok && !account) {
  log(bad("Cloudflare: account id not found"));
  if (!dryRun) process.exit(1);
}

const hasTerraform = run("terraform", ["version"]).ok;
const hasToken = Boolean(process.env.CLOUDFLARE_API_TOKEN);
if (hasTerraform) {
  log(ok("Terraform: installed"));
} else {
  log(bad("Terraform: not installed"));
  if (!dryRun) {
    log(dim("  Install: https://developer.hashicorp.com/terraform/install"));
    process.exit(1);
  }
  log(dim("  Continuing with offline plan."));
}
log(hasToken ? ok("Cloudflare API token: set") : bad("Cloudflare API token: missing"));
if (!hasToken) log(dim("  Needed for Access: infra/README.md"));

const rl = createInterface({ input, output });

/**
 * Ask until the answer validates. The validator may return false (generic
 * retry message) or a plain-English string explaining what's wrong. Empty
 * accepts the fallback when given, or returns null on an optional question;
 * on a required one it re-asks.
 */
async function ask(prompt, { validate = () => true, fallback = null, optional = false } = {}) {
  for (;;) {
    const answer = (await rl.question(prompt)).trim();
    if (answer === "") {
      if (fallback != null) return fallback;
      if (optional) return null;
      warn("this one can't be empty - try again (or press Ctrl+C to quit).");
      continue;
    }
    const verdict = validate(answer);
    if (verdict === true) return answer;
    warn(
      typeof verdict === "string"
        ? verdict
        : "hmm, that doesn't look right - try again (or press Ctrl+C to quit).",
    );
  }
}

/** Yes/no; `fallback` is the answer an empty Enter gives. */
async function askYN(prompt, fallback) {
  const hint = fallback === "y" ? "[Y/n]" : "[y/N]";
  for (;;) {
    const answer = (await rl.question(`${question(prompt)} ${dim(hint)} `)).trim().toLowerCase();
    if (answer === "") return fallback;
    if (["y", "yes"].includes(answer)) return "y";
    if (["n", "no"].includes(answer)) return "n";
  }
}

// --- questions ----------------------------------------------------------------

// In a dry run always ask for the Access inputs so the printed plan covers the
// complete user flow, even when the API token is not configured yet.
let provisionAccess = hasToken || dryRun;

if (!provisionAccess) {
  // Without a token the Access step cannot run at all; the question is only
  // continue-without-it vs abort. In a wired clone that is safe (the
  // existing Access config stays); in a fresh one it means nobody could
  // sign in, so Enter refuses there.
  log();
  const proceed = nonInteractive
    ? accessWired
    : (await askYN(
        accessWired
          ? "The sign-in protection already exists here. Skip it and continue?"
          : "The sign-in protection can't be created without the API key. Continue anyway?",
        accessWired ? "y" : "n",
      )) === "y";
  if (!proceed) {
    log();
    log(
      dim("No problem. Make the key with the pre-made link in infra/README.md, then run me again."),
    );
    log(dim("Nothing has been changed."));
    rl.close();
    process.exit(1);
  }
}

const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const isHost = (s) => HOST_RE.test(s) && !s.endsWith(".workers.dev");
const routeDefault = isHost(route) && route !== "runs.example.com" ? route : "";

function isValidTimeZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

if (flagTz && !isValidTimeZone(flagTz)) {
  console.error(
    red(`Invalid --tz "${flagTz}". Use an IANA zone, for example UTC or Europe/Berlin.`),
  );
  process.exit(1);
}

function isValidShoeTarget(value) {
  return /^\d+$/.test(value) && Number(value) >= 50 && Number(value) <= 5000;
}

if (flagShoeTargetKm && !isValidShoeTarget(flagShoeTargetKm)) {
  console.error(red(`Invalid --shoe-target-km "${flagShoeTargetKm}". Use 50-5000 (whole km).`));
  process.exit(1);
}

if (!nonInteractive) {
  log();
  rule("questions");
  log(dim("Press Enter to accept the suggestion in brackets."));
  log();
  log(`  ${bold("1/4")} App address`);
  log(dim("      A domain in your Cloudflare account, e.g. runs.yourname.com"));
  log(dim("      (workers.dev cannot use Access)."));
}
let domain = flagDomain;
if (!domain) {
  if (nonInteractive) missingFlag("--domain");
  domain = await ask(
    question(`App address${routeDefault ? ` ${dim(`[${routeDefault}]`)}` : ""}: `),
    {
      validate: (s) => isHost(s) || "Enter a domain like runs.yourname.com.",
      fallback: routeDefault || null,
    },
  );
}
if (!isHost(domain)) {
  console.error(red(`Invalid --domain "${domain}". Example: runs.yourname.com`));
  process.exit(1);
}

let emails = flagEmails;
if (provisionAccess && !emails) {
  if (nonInteractive) missingFlag("--emails");
  const isEmails = (s) =>
    s.split(",").every((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim())) ||
    "Use full emails, comma-separated.";
  log();
  log(`  ${bold("2/4")} Allowed emails`);
  log(dim("      Comma-separated; anyone listed can sign in."));
  emails = await ask(question("Email addresses: "), { validate: isEmails });
} else if (!emails) {
  log();
  log(dim("2/4 Allowed emails - already configured"));
}

const initialIngest = preparedConfigs?.ingest ?? readText(INGEST_CONFIG);
const currentTz = /DISPLAY_TZ\s*=\s*"([^"]+)"/.exec(initialIngest)?.[1] ?? "";
const machineTz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
const tzDefault = isValidTimeZone(currentTz) ? currentTz : machineTz;
let tz = flagTz;
if (!tz) {
  if (nonInteractive) tz = tzDefault;
  else {
    log();
    log(`  ${bold("3/4")} Timezone`);
    log(dim("      For times and generated run names."));
    tz = await ask(question(`Timezone ${dim(`[${tzDefault}]`)}: `), {
      validate: (s) => isValidTimeZone(s) || "Enter an IANA zone, e.g. UTC.",
      fallback: tzDefault,
    });
  }
}

const currentShoeTarget =
  /"DEFAULT_SHOE_TARGET_KM":\s*"([^"]+)"/.exec(initialDashboard)?.[1] ?? "700";
let shoeTargetKm = flagShoeTargetKm;
if (!shoeTargetKm) {
  if (nonInteractive) shoeTargetKm = currentShoeTarget;
  else {
    log();
    log(`  ${bold("4/4")} Shoe mileage target`);
    log(dim("      Default replacement km for shoes; each pair can override it later."));
    shoeTargetKm = await ask(question(`Shoe target km ${dim(`[${currentShoeTarget}]`)}: `), {
      validate: (s) => isValidShoeTarget(s) || "Enter a whole number between 50 and 5000.",
      fallback: currentShoeTarget,
    });
  }
}

// --- plan, confirm, then run setup -------------------------------------------

const plannedEmails = (emails || "")
  .split(",")
  .map((email) => email.trim())
  .filter(Boolean);
const plan = await createPlan({
  root: ROOT,
  localOnly: false,
  domain,
  emails: plannedEmails,
  team: flagTeam,
  account: flagAccount,
  timezone: tz,
  shoeTargetKm,
  dbName: "runs",
  force: false,
  planOnly: dryRun,
  deploy: dryRun || noDeploy ? "skip" : nonInteractive ? "auto" : "ask",
});

log();
log(renderPlan(plan));
log();
if (dryRun) {
  rl.close();
  process.exit(0);
}

if (!nonInteractive) {
  const go = await askYN("Apply this plan?", "y");
  if (go !== "y") {
    log(dim("Nothing changed."));
    rl.close();
    process.exit(0);
  }
}

log();
rule("applying");
if (provisionAccess) log(dim("Terraform will show its plan; type yes to allow it."));
log(dim("This may take a minute."));
log();

const setupArgs = ["scripts/setup.mjs", "--tz", tz, "--shoe-target-km", shoeTargetKm, "--quiet"];
if (provisionAccess) setupArgs.push("--domain", domain, "--emails", emails);
else if (domain !== route) setupArgs.push("--domain", domain);
if (flagTeam) setupArgs.push("--team", flagTeam);
if (flagAccount) setupArgs.push("--account", flagAccount);

const setup = run("node", setupArgs, { inherit: true });
if (!setup.ok) {
  log();
  warn("Setup failed; fix the error above and rerun.");
  rl.close();
  process.exit(1);
}

// --- results ------------------------------------------------------------------

const token = /^ENDPOINT_TOKEN=(.+)$/m.exec(readText(INGEST_VARS))?.[1]?.trim() ?? "";
if (!token) {
  warn("setup completed but apps/fitotrack-ingest/.dev.vars has no ENDPOINT_TOKEN.");
  rl.close();
  process.exit(1);
}

async function workersDevSubdomain() {
  if (!process.env.CLOUDFLARE_API_TOKEN) return null;
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/workers/subdomain`,
      { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } },
    );
    return (await res.json())?.result?.subdomain ?? null;
  } catch {
    return null; // the token may lack Workers read; the deploy prints the URL anyway
  }
}
const subdomain = await workersDevSubdomain();
const finalRoute = /"pattern":\s*"([^"]+)"/.exec(readText(DASHBOARD_CONFIG))?.[1] ?? domain;
const ingestHost =
  subdomain != null
    ? `fitotrack-ingest.${subdomain}.workers.dev`
    : "fitotrack-ingest.<your-subdomain>.workers.dev";
const fitotrackUrl = `https://${ingestHost}/fitotrack/${token}`;

// --- deploy (or not) ----------------------------------------------------------

let deployed = false;
if (noDeploy) {
  log();
  log(dim("Publish skipped (--no-deploy). Run `pnpm run deploy:runs` when ready."));
} else {
  log();
  const go = nonInteractive ? "y" : await askYN("Publish the Workers now?", "y");
  if (go === "y") {
    rl.close();
    log();
    log(dim("Publishing..."));
    const dep = run("pnpm", ["run", "deploy:runs"], { inherit: true });
    deployed = dep.ok;
    if (!dep.ok) warn("Publish failed. Run `pnpm run deploy:runs` to retry.");
  } else {
    log(dim("Publish later with: pnpm run deploy:runs"));
  }
}
rl.close();

// --- summary ------------------------------------------------------------------

log();
log(green(bold(deployed ? "Done - your app is live." : "Done - your app is ready.")));
log();
log(`  ${bold("Open your app")}`);
log(`    https://${finalRoute}`);
log(dim(`    Sign in as ${emails || "your email"} (one-time code).`));
log();
log(`  ${bold("Connect FitoTrack (once)")}`);
log(dim("    Settings > Database > Auto Export > workout-gpx > http-post"));
log(dim("    Paste this URL (treat it like a password):"));
log(`    ${bold(green(fitotrackUrl))}`);
log();
if (!deployed) log(dim("  Publish when ready: pnpm run deploy:runs"));
log();
