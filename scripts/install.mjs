#!/usr/bin/env node
// In-place setup for a standalone Git clone. install.sh clones the public
// repository first, then invokes this script from its root.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { bold, dim, green } from "./lib/ansi.mjs";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const dryRun = has("--dry-run");
const value = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith("--") ? args[index + 1] : "";
};
const interactive = Boolean(input.isTTY && output.isTTY);

function fail(message) {
  throw new Error(message);
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32" && command === "pnpm",
  });
  if (result.error) fail(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0)
    fail(`${command} ${commandArgs.join(" ")} exited with ${result.status}.`);
}

async function ask(question, fallback = "") {
  const rl = createInterface({ input, output });
  try {
    const answer = (await rl.question(question)).trim();
    return answer || fallback;
  } finally {
    rl.close();
  }
}

async function confirm(question, fallback = true) {
  const hint = fallback ? "[Y/n]" : "[y/N]";
  for (;;) {
    const answer = (await ask(`${question} ${hint} `)).toLowerCase();
    if (!answer) return fallback;
    if (answer === "y" || answer === "yes") return true;
    if (answer === "n" || answer === "no") return false;
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
if (!["running-log", "runs-tracker"].includes(pkg.name)) {
  fail("This installer must run from a standalone Running Log clone.");
}

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) fail(`Node 22+ is required (you have ${process.version}).`);

let cloud = has("--cloud");
if (cloud && has("--local")) fail("Use either --local or --cloud, not both.");
if (!cloud && !has("--local")) {
  if (interactive && !has("--yes")) {
    const mode = await ask("Run locally or deploy to Cloudflare? [local/cloud] (local): ", "local");
    cloud = mode.toLowerCase() === "cloud";
  }
}

console.log();
console.log(bold(`Setting up Running Log ${cloud ? "on Cloudflare" : "locally"}`));
console.log(dim(`  ${ROOT}`));
if (dryRun) console.log(dim("  dry run: no changes"));
console.log();

const pnpm = spawnSync("pnpm", ["--version"], { encoding: "utf8" });
if (pnpm.status !== 0) {
  fail("pnpm is required. Run `corepack enable pnpm`, then run this installer again.");
}
if (!has("--no-install") && !dryRun) {
  run("pnpm", ["install"]);
  console.log(green("✔ Dependencies installed"));
}

if (cloud) {
  const createArgs = ["scripts/create.mjs"];
  if (has("--yes")) createArgs.push("--yes");
  for (const flag of ["--domain", "--emails", "--tz", "--team", "--account"]) {
    const setting = value(flag);
    if (setting) createArgs.push(flag, setting);
  }
  if (dryRun) createArgs.push("--dry-run");
  if (has("--no-deploy")) createArgs.push("--no-deploy");
  // The underlying wizard deploys after --yes unless --no-deploy is present.
  // Require an explicit --deploy for unattended installs, never implied consent.
  if (!has("--deploy") && (!interactive || has("--yes")) && !dryRun) {
    createArgs.push("--no-deploy");
  }
  run(process.execPath, createArgs);
} else if (dryRun) {
  run(process.execPath, ["scripts/setup.mjs", "--local-only", "--dry-run", "--quiet"]);
} else {
  run(process.execPath, ["scripts/setup.mjs", "--local-only", "--quiet"]);

  if (has("--mock")) {
    const devVars = path.join(ROOT, "apps", "runs-dashboard", ".dev.vars");
    const current = fs.existsSync(devVars) ? fs.readFileSync(devVars, "utf8") : "";
    if (!/^MOCK_DATA=/m.test(current)) {
      fs.writeFileSync(devVars, `${current.replace(/\n*$/, "\n")}MOCK_DATA=1\n`, { mode: 0o600 });
    }
  }

  let start = has("--start");
  if (!start && !has("--no-run") && interactive && !has("--yes")) {
    start = await confirm("Start the dashboard now?", true);
  }
  if (start && !has("--no-run")) {
    console.log(dim("Press Ctrl+C to stop the dashboard."));
    run("pnpm", ["run", "dev"]);
  } else {
    console.log();
    console.log(green("Local setup is ready."));
    console.log("  pnpm run dev");
    console.log("  ./tracker.sh update --check");
  }
}
