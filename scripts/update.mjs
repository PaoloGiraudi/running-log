#!/usr/bin/env node
// Check for or install a fast-forward update of a Git-based Running Log install.
// No cloud resources are touched unless --deploy is explicitly supplied.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkForUpdates, updateRepository } from "./lib/update.mjs";
import { bold, dim, red } from "./lib/ansi.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const help = `
${bold("Running Log updates")}

Usage:
  node scripts/update.mjs --check [options]
  node scripts/update.mjs [--yes] [options]

Options:
  --check          Check the remote VERSION and exit without changing code.
  --quiet          With --check, suppress normal output (used in the background).
  --yes            Install without prompting. Required outside an interactive terminal.
  --deploy         After the local update, apply remote migrations and deploy both Workers.
  --no-install     Do not run pnpm install after updating the code.
  --no-migrate     Do not apply local D1 migrations. Not valid with --deploy.
  --remote <name>  Git remote to read (default: origin).
  --branch <name>  Stable branch to track (default: the remote HEAD branch).
  --help           Show this help.

The updater only fast-forwards a clean repository. It never stashes, resets, or
overwrites local work. Checking for updates never deploys or touches D1.
`;

function parseArgs(args) {
  const options = {
    check: false,
    quiet: false,
    yes: false,
    deploy: false,
    install: true,
    localMigrations: true,
    remote: "origin",
    branch: undefined,
    help: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case "--check":
        options.check = true;
        break;
      case "--quiet":
        options.quiet = true;
        break;
      case "--yes":
      case "-y":
        options.yes = true;
        break;
      case "--deploy":
        options.deploy = true;
        break;
      case "--no-install":
        options.install = false;
        break;
      case "--no-migrate":
        options.localMigrations = false;
        break;
      case "--remote":
      case "--branch": {
        const value = args[++i];
        if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value.`);
        options[arg.slice(2)] = value;
        break;
      }
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        throw new Error(`Unknown option ${arg}. Use --help for usage.`);
    }
  }
  return options;
}

export async function main(args = process.argv.slice(2), { root = ROOT } = {}) {
  const options = parseArgs(args);
  if (options.help) {
    console.log(help);
    return 0;
  }
  if (options.check && options.deploy) {
    throw new Error("--check never deploys. Remove --deploy.");
  }
  if (options.deploy && !options.localMigrations) {
    throw new Error("--no-migrate cannot be combined with --deploy.");
  }
  if (options.check) {
    const info = await checkForUpdates({
      root,
      remote: options.remote,
      branch: options.branch,
    });
    if (!options.quiet) {
      if (info.updateAvailable) {
        console.log(
          `Running Log ${info.latestVersion} is available (installed ${info.currentVersion}).`,
        );
        console.log("Run ./tracker.sh update to review and install it.");
      } else if (info.newerThanRemote) {
        console.log(
          `Installed version ${info.currentVersion} is newer than ${info.remoteRef} (${info.latestVersion}).`,
        );
      } else {
        console.log(`Running Log is up to date (${info.currentVersion}).`);
      }
    }
    return 0;
  }
  if (!options.yes && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new Error("A non-interactive update needs --yes. No files were changed.");
  }
  const result = await updateRepository({
    root,
    remote: options.remote,
    branch: options.branch,
    yes: options.yes,
    deploy: options.deploy,
    install: options.install,
    localMigrations: options.localMigrations,
  });
  if (result.updated && !result.deployed && options.deploy) {
    console.log(dim("Deployment skipped. Local code remains updated."));
  }
  return 0;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(red(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  });
}
