#!/usr/bin/env node
// Small local command dispatcher for a Git-based Running Log installation.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bold, dim, red } from "./lib/ansi.mjs";
import { cachedUpdateNotice, scheduleUpdateCheck } from "./lib/update.mjs";
import { main as updateMain } from "./update.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [command = "help", ...args] = process.argv.slice(2);

const help = `
${bold("Running Log")}

Usage:
  ./tracker.sh <command> [options]

Commands:
  create           Run the interactive Cloudflare setup wizard.
  setup            Run setup directly; for example: ./tracker.sh setup --local-only
  dev              Start the local dashboard.
  deploy           Deploy ingest and dashboard (an explicit deployment action).
  update           Fast-forward local code; add --deploy to update Workers too.
  update --check   Check for a new release without changing code.
  --version        Print the installed template version.
  --help           Show this help.

A cached update notice is refreshed in the background at most once per day.
Set RUNS_TRACKER_NO_UPDATE_CHECK=1 to disable background checks.
`;

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32" && command === "pnpm",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

const activeCommand = ["create", "setup", "dev", "deploy"].includes(command);
if (activeCommand) {
  const notice = cachedUpdateNotice(ROOT);
  if (notice) console.log(`${dim(notice)}\n`);
  scheduleUpdateCheck(ROOT);
}

try {
  let status = 0;
  switch (command) {
    case "update":
      status = await updateMain(args, { root: ROOT });
      break;
    case "create":
      status = run(process.execPath, ["scripts/create.mjs", ...args]);
      break;
    case "setup":
      status = run(process.execPath, ["scripts/setup.mjs", ...args]);
      break;
    case "dev":
      status = run("pnpm", ["run", "dev", ...args]);
      break;
    case "deploy":
      status = run("pnpm", ["run", "deploy:runs", ...args]);
      break;
    case "--version":
    case "version":
      console.log(fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim());
      break;
    case "help":
    case "--help":
    case "-h":
      console.log(help);
      break;
    default:
      console.error(red(`Unknown command "${command}".`));
      console.log(help);
      status = 1;
  }
  process.exitCode = status;
} catch (error) {
  console.error(red(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
