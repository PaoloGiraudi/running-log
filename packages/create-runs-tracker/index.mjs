#!/usr/bin/env node
// create-runs-tracker - scaffold a self-hosted runs tracker.
//
//   node packages/create-runs-tracker/index.mjs my-runs
//   node packages/create-runs-tracker/index.mjs my-runs --yes \
//     --domain runs.example.com --emails you@example.com --tz UTC
//   node packages/create-runs-tracker/index.mjs --print-prompt
//
// Workspace tool, not an npm package: run it from the repository checkout.
// The heavy lifting (Cloudflare login, D1, migrations, Access, deploy) is the
// scaffolded project's own `scripts/create.mjs`; this entry only copies the
// template, installs dependencies and forwards the flags.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bold, dim, green, red } from "./lib/ansi.mjs";
import { confirm, intro, select, text } from "./lib/prompts.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.join(HERE, "package.json"), "utf8"));

const BOOLEAN_FLAGS = new Set([
  "yes",
  "local",
  "cloud",
  "no-run",
  "dry-run",
  "no-install",
  "no-git",
  "no-setup",
  "no-deploy",
  "force",
  "print-prompt",
  "help",
  "version",
]);
const VALUE_FLAGS = new Set(["domain", "emails", "tz", "team", "account", "template"]);

const flags = {};
const positionals = [];

for (let i = 0; i < process.argv.length - 2; i++) {
  const arg = process.argv[i + 2];
  if (arg === "--") {
    positionals.push(...process.argv.slice(i + 3));
    break;
  }
  if (arg === "-h") {
    flags.help = true;
    continue;
  }
  if (arg === "-y") {
    flags.yes = true;
    continue;
  }
  if (!arg.startsWith("-")) {
    positionals.push(arg);
    continue;
  }
  const equals = arg.indexOf("=");
  const name = arg.slice(2, equals === -1 ? undefined : equals);
  if (BOOLEAN_FLAGS.has(name)) {
    flags[name] = true;
    continue;
  }
  if (VALUE_FLAGS.has(name)) {
    if (equals !== -1) {
      flags[name] = arg.slice(equals + 1);
    } else {
      const value = process.argv[i + 3];
      if (value === undefined || value.startsWith("--")) fail(`--${name} needs a value.`);
      flags[name] = value;
      i++;
    }
    continue;
  }
  fail(`Unknown option --${name}. Run with --help.`);
}

const log = (message = "") => console.log(message);
const step = (message) => log(dim(`· ${message}`));

function fail(message) {
  console.error(red(message));
  process.exit(1);
}

for (const event of ["uncaughtException", "unhandledRejection"]) {
  process.on(event, (error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(red(`\n${message}`));
    process.exit(1);
  });
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd,
    env: options.env,
    stdio: options.quiet ? "pipe" : "inherit",
    encoding: "utf8",
    shell: options.shell ?? false,
  });
  if (result.error) throw new Error(`${command} failed to start: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = options.quiet
      ? (result.stderr || result.stdout || "").trim().split("\n").slice(-3).join("\n")
      : "";
    throw new Error(
      `${command} ${commandArgs.join(" ")} exited with ${result.status}${detail ? `\n${detail}` : ""}`,
    );
  }
  return result;
}

function ensureTemplate() {
  if (flags.template) {
    const dir = path.resolve(process.cwd(), flags.template);
    if (!fs.existsSync(path.join(dir, "package.json"))) {
      fail(`--template ${dir} does not look like a runs-tracker template.`);
    }
    return dir;
  }
  const bundled = path.join(HERE, "template");
  if (fs.existsSync(path.join(bundled, "package.json"))) return bundled;

  // Running from a checkout: build the template from this repository first.
  const sync = path.join(HERE, "scripts", "sync-template.mjs");
  if (!fs.existsSync(sync)) {
    fail(
      "This checkout is missing the generated template. Run: node packages/create-runs-tracker/scripts/sync-template.mjs",
    );
  }
  step("Building the template from this checkout...");
  run(process.execPath, [sync], { quiet: true });
  return bundled;
}

function nonEmptyDirectory(dir) {
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some((entry) => entry !== ".git" && entry !== ".DS_Store");
}

const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const isHost = (value) => HOST_RE.test(value) && !value.endsWith(".workers.dev");
const isEmailList = (value) =>
  value.split(",").every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));

function isValidTimeZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const machineTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
let targetArg = positionals[0] ?? "running-log";
let cloudMode = Boolean(flags.cloud);

async function configure() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;
  if (flags.yes || flags["no-setup"]) return;

  intro("Runs tracker", "A self-hosted dashboard for your runs.");

  if (!flags.cloud && !flags.local) {
    const mode = await select({
      message: "How do you want to run it?",
      options: [
        { value: "local", label: "Run locally", hint: "no Cloudflare account needed" },
        { value: "cloud", label: "Deploy to Cloudflare", hint: "D1 + Access + Workers" },
      ],
    });
    cloudMode = mode === "cloud";
    flags.cloud = cloudMode;
    flags.local = !cloudMode;
  }

  if (!positionals[0]) {
    targetArg = await text({
      message: "Project directory",
      initial: "running-log",
      validate: (value) => value.length > 0 || "Enter a directory name.",
    });
  }

  if (cloudMode) {
    if (!flags.domain) {
      flags.domain = await text({
        message: "Dashboard hostname",
        placeholder: "runs.example.com",
        validate: (value) =>
          isHost(value) || "Use a hostname in your Cloudflare zone, not workers.dev.",
      });
    }
    if (!flags.emails) {
      flags.emails = await text({
        message: "Allowed emails",
        placeholder: "you@example.com",
        validate: (value) => isEmailList(value) || "Use comma-separated email addresses.",
      });
    }
    if (!flags.tz) {
      flags.tz = await text({
        message: "Timezone",
        initial: machineTimezone,
        validate: (value) => isValidTimeZone(value) || "Use an IANA zone, e.g. UTC.",
      });
    }
    if (!flags.team) {
      flags.team = await text({
        message: "Zero Trust team name",
        placeholder: "optional, auto-detect",
        optional: true,
      });
    }
    if (!flags.account) {
      flags.account = await text({
        message: "Cloudflare account id",
        placeholder: "optional, auto-detect",
        optional: true,
      });
    }

    if (!process.env.CLOUDFLARE_API_TOKEN) {
      const localInstead = await confirm({
        message: "CLOUDFLARE_API_TOKEN is not set. Run locally instead?",
        initial: true,
      });
      if (localInstead) {
        cloudMode = false;
        flags.cloud = false;
        flags.local = true;
      } else {
        fail("Set CLOUDFLARE_API_TOKEN with Access edit permissions, then run the command again.");
      }
    }
    if (cloudMode) flags.yes = true;
  }

  if (!cloudMode) {
    const data = await select({
      message: "Start with",
      options: [
        { value: "empty", label: "Empty local database", hint: "recommended" },
        { value: "mock", label: "Demo fixtures", hint: "MOCK_DATA=1" },
      ],
    });
    flags.fixtures = data === "mock";
  }
}

function findPnpm() {
  const probe = spawnSync("pnpm", ["--version"], {
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (probe.status === 0) {
    return { command: "pnpm", env: process.env, label: probe.stdout.trim() };
  }

  // Corepack ships with Node; enabling the shim is the least surprising fix.
  const corepack = spawnSync("corepack", ["enable", "pnpm"], { encoding: "utf8" });
  if (corepack.status === 0) {
    const again = spawnSync("pnpm", ["--version"], {
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (again.status === 0) {
      return { command: "pnpm", env: process.env, label: again.stdout.trim() };
    }
  }

  // Last resort: a temporary pnpm shim backed by npx, so the scaffolded
  // scripts (which call `pnpm` directly) keep working.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "create-runs-tracker-"));
  const shim = path.join(bin, "pnpm");
  fs.writeFileSync(shim, '#!/bin/sh\nexec npx --yes pnpm@11.18.0 "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "pnpm.cmd"), "@npx --yes pnpm@11.18.0 %*\r\n");
  const env = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
  };
  const npx = spawnSync("npx", ["--version"], {
    encoding: "utf8",
    env,
    shell: process.platform === "win32",
  });
  if (npx.status !== 0) {
    fail("pnpm is not installed. Install Node 22+ with corepack, or run `npm install -g pnpm`.");
  }
  return { command: "pnpm", env, label: "pnpm via npx" };
}

const help = `
${bold("create-runs-tracker")} ${dim(`v${PKG.version}`)}

Scaffold a self-hosted runs tracker: a SvelteKit dashboard on Cloudflare
Workers, a D1 database, Cloudflare Access sign-in, and a FitoTrack ingest
endpoint.

By default this runs the dashboard locally: copy, pnpm install, a local D1
database, then pnpm run dev. Add --cloud to provision Cloudflare Access and
deploy both Workers.

${bold("Usage")}
  node packages/create-runs-tracker/index.mjs [directory] [options]

${dim("Run from the repository root. This is a workspace tool, not an npm package.")}

Running with no flags opens an interactive config: local vs Cloudflare, the
project directory, then either local fixture data or the Cloudflare hostname,
emails and timezone.

${bold("Options")}
  --cloud               Provision Cloudflare/Access and optionally deploy.
  --local               Local app only (default).
  --no-run              With local mode, do not start the dev server.
  --yes                 No questions (local defaults; with --cloud requires
                        --domain and --emails).
  --domain <host>       Dashboard hostname, e.g. runs.example.com.
  --emails <list>       Comma-separated Access allow list.
  --tz <zone>           Display timezone, e.g. UTC. Defaults to this machine.
  --team <name>         Zero Trust team name (the <name> in <name>.cloudflareaccess.com).
  --account <id>        Cloudflare account id, when the token cannot read it.
  --dry-run             With --cloud, print the setup plan and change nothing;
                        with local mode, prepare without starting the server.
  --no-deploy           Scaffold and provision, leave deployment for later.
  --no-install          Skip pnpm install.
  --no-setup            Only copy files; do not run the setup wizard.
  --no-git              Do not run git init.
  --force               Scaffold into a non-empty directory.
  --template <dir>      Use a local template instead of the bundled one.
  --print-prompt        Print the copy-paste agent prompt and exit.
  --version             Print the version.
  --help                Show this help.

${bold("Examples")}
  node packages/create-runs-tracker/index.mjs my-runs
  node packages/create-runs-tracker/index.mjs my-runs --cloud
  node packages/create-runs-tracker/index.mjs my-runs --cloud --yes \\
    --domain runs.example.com --emails me@example.com --tz UTC

${bold("With --cloud, before provisioning")}
  - Enable Zero Trust once (dashboard > Zero Trust > Enable Access).
  - Export CLOUDFLARE_API_TOKEN with Access edit permissions.
  - Log in once with: pnpm exec wrangler login
  - Install Terraform 1.x.

${dim("The scaffolded project has its own README and SETUP.md.")}
`;

if (flags.help) {
  log(help);
  process.exit(0);
}
if (flags.version) {
  log(PKG.version);
  process.exit(0);
}

const template = ensureTemplate();

if (flags["print-prompt"]) {
  const prompt = path.join(template, "AGENT_PROMPT.md");
  if (!fs.existsSync(prompt)) fail("This template has no AGENT_PROMPT.md.");
  log(fs.readFileSync(prompt, "utf8"));
  process.exit(0);
}

const [major] = process.versions.node.split(".").map(Number);
if (major < 22) {
  fail(`Node 22+ is required (you have ${process.version}). Update Node, then rerun.`);
}

await configure();
const target = path.resolve(process.cwd(), targetArg);
if (cloudMode && flags.local) fail("Use either --local or --cloud, not both.");

if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) {
  fail(`${target} exists and is not a directory.`);
}
if (nonEmptyDirectory(target) && !flags.force) {
  fail(
    `${target} is not empty. Choose another directory, or pass --force to copy the template over it.`,
  );
}

if (cloudMode && flags.yes && !flags["no-setup"]) {
  if (!flags.domain) fail("--yes needs --domain, e.g. --domain runs.example.com.");
  if (!flags.emails) fail("--yes needs --emails, e.g. --emails you@example.com.");
  if (!process.env.CLOUDFLARE_API_TOKEN) {
    fail(
      "--yes needs CLOUDFLARE_API_TOKEN so the sign-in protection can be created.\n" +
        "Make a 1-day token from the pre-filled link in infra/README.md, export it, then rerun.\n" +
        "Or scaffold only with --no-setup and run `pnpm run create` yourself.",
    );
  }
}

log();
log(bold("Creating your runs tracker"));
log(dim(`  from ${template}`));
log(dim(`  into ${target}`));
log();

fs.mkdirSync(target, { recursive: true });
fs.cpSync(template, target, { recursive: true, force: true });
// A scaffold is a snapshot, not a clone of the upstream release history. Keep
// this marker with the project so the updater can explain that distinction
// instead of failing later on a missing remote or an unborn Git branch.
fs.writeFileSync(path.join(target, ".runs-tracker-scaffold"), "generated-scaffold\n");
log(green(`✔ Copied the template`));

if (!flags["no-git"]) {
  try {
    if (!fs.existsSync(path.join(target, ".git"))) {
      run("git", ["init", "-b", "main"], {
        cwd: target,
        quiet: true,
        shell: process.platform === "win32",
      });
      log(green("✔ Initialized a git repository"));
    }
  } catch {
    // git is optional; the project works without it.
  }
}

const pnpm = findPnpm();

if (!flags["no-install"]) {
  log();
  log(dim(`Installing dependencies (${pnpm.label})...`));
  run(pnpm.command, ["install"], {
    cwd: target,
    env: pnpm.env,
    shell: process.platform === "win32",
  });
  log(green("✔ Dependencies installed"));
}

if (!flags["no-setup"]) {
  if (cloudMode) {
    const createArgs = ["scripts/create.mjs"];
    if (flags.yes) createArgs.push("--yes");
    if (flags.domain) createArgs.push("--domain", flags.domain);
    if (flags.emails) createArgs.push("--emails", flags.emails);
    if (flags.tz) createArgs.push("--tz", flags.tz);
    if (flags.team) createArgs.push("--team", flags.team);
    if (flags.account) createArgs.push("--account", flags.account);
    if (flags["dry-run"]) createArgs.push("--dry-run");
    if (flags["no-deploy"]) createArgs.push("--no-deploy");

    log();
    run(process.execPath, createArgs, { cwd: target, env: pnpm.env });
  } else {
    log();
    log(dim("Preparing the local database..."));
    run(process.execPath, ["scripts/setup.mjs", "--local-only", "--quiet"], {
      cwd: target,
      env: pnpm.env,
    });

    if (flags.fixtures) {
      const devVars = path.join(target, "apps", "runs-dashboard", ".dev.vars");
      if (fs.existsSync(devVars)) {
        const text = fs.readFileSync(devVars, "utf8");
        if (!/^MOCK_DATA=/m.test(text)) fs.appendFileSync(devVars, "\nMOCK_DATA=1\n");
      }
    }

    if (!flags["no-run"] && !flags["dry-run"]) {
      log();
      log(bold(green("Your runs tracker is running at http://localhost:5173")));
      log(dim("Press Ctrl+C to stop."));
      log();
      const dev = spawnSync(pnpm.command, ["run", "dev"], {
        cwd: target,
        env: pnpm.env,
        stdio: "inherit",
        shell: process.platform === "win32",
      });
      const status = dev.status ?? 1;
      log();
      if (status === 0 || status === 130 || status === 143) {
        log(dim("Stopped."));
        process.exit(0);
      }
      console.error(red(`pnpm run dev exited with status ${status}.`));
      process.exit(status);
    }
  }
}

log();
log(bold(green("Done.")));
log(`  ${bold(target)}`);
const relative = path.relative(process.cwd(), target) || ".";
log(dim(`  cd ${relative}`));
if (flags["no-setup"]) {
  if (cloudMode) {
    log(dim("  pnpm run create        # provision Cloudflare and print the FitoTrack URL"));
  } else {
    log(dim("  pnpm run setup --local-only && pnpm run dev"));
  }
} else {
  log(dim("  pnpm run dev           # local dashboard (local D1)"));
}
log();
