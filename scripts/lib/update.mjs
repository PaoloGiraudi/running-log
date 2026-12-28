import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export const UPDATE_CACHE_FILE = ".runs-tracker/update-check.json";
export const UPDATE_ATTEMPT_FILE = ".runs-tracker/update-check-attempt.json";
export const PENDING_UPDATE_FILE = ".runs-tracker/pending-update.json";
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const GENERATED_SCAFFOLD_FILE = ".runs-tracker-scaffold";

export function compareVersions(a, b) {
  const parse = (value) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(value).trim());
    if (!match) throw new Error(`Invalid version "${value}". Expected a version like 0.2.0.`);
    return {
      numbers: match.slice(1, 4).map(Number),
      prerelease: match[4]?.split(".") ?? null,
    };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] > right.numbers[i] ? 1 : -1;
  }
  if (left.prerelease == null && right.prerelease != null) return 1;
  if (left.prerelease != null && right.prerelease == null) return -1;
  if (left.prerelease == null && right.prerelease == null) return 0;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < length; i++) {
    const aPart = left.prerelease[i];
    const bPart = right.prerelease[i];
    if (aPart === undefined) return -1;
    if (bPart === undefined) return 1;
    if (aPart === bPart) continue;
    const aNumber = /^\d+$/.test(aPart);
    const bNumber = /^\d+$/.test(bPart);
    if (aNumber && bNumber) return Number(aPart) > Number(bPart) ? 1 : -1;
    if (aNumber !== bNumber) return aNumber ? -1 : 1;
    return aPart > bPart ? 1 : -1;
  }
  return 0;
}

function commandResult(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: "utf8",
    shell: false,
    stdio: options.inherit ? "inherit" : "pipe",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`);
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

export function git(root, args, { allowFailure = false } = {}) {
  const result = commandResult("git", args, { cwd: root });
  if (!allowFailure && result.status !== 0) {
    const detail = (result.stderr || result.stdout).trim();
    throw new Error(`git ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`);
  }
  return result;
}

function assertSafeRef(value, label) {
  const text = String(value ?? "");
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(text) ||
    text.includes("..") ||
    text.includes("//") ||
    text.endsWith("/") ||
    text.endsWith(".lock")
  ) {
    throw new Error(`Invalid ${label} "${text}". Use a plain Git branch name.`);
  }
  return text;
}

export function ensureRepository(root) {
  const result = git(root, ["rev-parse", "--show-toplevel"]);
  const actual = fs.realpathSync(result.stdout.trim());
  const expected = fs.realpathSync(root);
  if (actual !== expected) {
    throw new Error(`Run the tracker from the repository root: ${actual}`);
  }
  return actual;
}

export function readInstalledVersion(root) {
  const file = path.join(root, "VERSION");
  if (!fs.existsSync(file)) {
    throw new Error("VERSION is missing. Updates need a repository with release versions.");
  }
  const version = fs.readFileSync(file, "utf8").trim();
  compareVersions(version, version);
  return version;
}

function writePrivateJson(root, relativeFile, value) {
  const file = path.join(root, relativeFile);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // best effort (Windows)
  }
}

function readJsonFile(root, relativeFile) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, relativeFile), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeUpdateCache(root, value) {
  writePrivateJson(root, UPDATE_CACHE_FILE, value);
}

export function readUpdateCache(root) {
  return readJsonFile(root, UPDATE_CACHE_FILE);
}

export function readPendingUpdate(root) {
  return readJsonFile(root, PENDING_UPDATE_FILE);
}

export function writePendingUpdate(root, value) {
  writePrivateJson(root, PENDING_UPDATE_FILE, value);
}

export function clearPendingUpdate(root) {
  fs.rmSync(path.join(root, PENDING_UPDATE_FILE), { force: true });
}

function readUpdateAttempt(root) {
  return readJsonFile(root, UPDATE_ATTEMPT_FILE);
}

function writeUpdateAttempt(root, value) {
  writePrivateJson(root, UPDATE_ATTEMPT_FILE, value);
}

export function isStandaloneInstall(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    return ["running-log", "runs-tracker"].includes(pkg?.name);
  } catch {
    return false;
  }
}

export function isGeneratedScaffold(root) {
  return fs.existsSync(path.join(root, GENERATED_SCAFFOLD_FILE));
}

export function ensureStandaloneInstall(root) {
  if (isGeneratedScaffold(root)) {
    throw new Error(
      "This generated scaffold is a standalone snapshot, so ./tracker.sh update is not supported. " +
        "For an updateable installation, use the curl installer from " +
        "https://github.com/PaoloGiraudi/running-log#quick-start. Nothing was fetched or changed.",
    );
  }
  if (!isStandaloneInstall(root)) {
    throw new Error(
      "Updates only run in a standalone Running Log clone. " +
        "This checkout is not one, so no files were changed.",
    );
  }
}

function resolveBranch(root, remote, requestedBranch) {
  if (requestedBranch != null) return assertSafeRef(requestedBranch, "branch");
  // Refresh origin/HEAD when the network is available; fall back to the
  // clone-time value, then the current branch, then main.
  git(root, ["remote", "set-head", remote, "--auto"], { allowFailure: true });
  const head = git(root, ["symbolic-ref", "--quiet", "--short", `refs/remotes/${remote}/HEAD`], {
    allowFailure: true,
  });
  if (head.status === 0) {
    const value = head.stdout.trim();
    const prefix = `${remote}/`;
    if (value.startsWith(prefix)) return assertSafeRef(value.slice(prefix.length), "branch");
  }
  const current = git(root, ["branch", "--show-current"], { allowFailure: true }).stdout.trim();
  if (current && current !== "HEAD") return assertSafeRef(current, "branch");
  return "main";
}

export async function checkForUpdates({ root, remote = "origin", branch, cache = true } = {}) {
  // Scaffolds may not have a Git repository at all, so identify them before
  // asking Git for repository details and provide the useful explanation.
  ensureStandaloneInstall(root);
  ensureRepository(root);
  assertSafeRef(remote, "remote");
  if (remote.includes("/")) throw new Error("Remote name must not contain '/'.");
  branch = resolveBranch(root, remote, branch);
  const currentVersion = readInstalledVersion(root);
  const remoteRef = `${remote}/${branch}`;
  git(root, ["fetch", "--quiet", "--no-tags", remote, branch]);
  const latestVersion = git(root, ["show", `${remoteRef}:VERSION`]).stdout.trim();
  compareVersions(latestVersion, latestVersion);
  const comparison = compareVersions(currentVersion, latestVersion);
  const result = {
    checkedAt: new Date().toISOString(),
    currentVersion,
    latestVersion,
    updateAvailable: comparison < 0,
    newerThanRemote: comparison > 0,
    remoteRef,
  };
  if (cache) writeUpdateCache(root, result);
  return result;
}

function assertCleanWorktree(root) {
  const result = git(root, ["status", "--porcelain", "--untracked-files=no"]);
  if (result.stdout.trim()) {
    throw new Error(
      "Local tracked changes were found. Update stopped before changing anything.\n" +
        "Commit or stash your changes, then retry. The updater never stashes or resets them for you.",
    );
  }
}

function defaultRun(command, args, { cwd }) {
  const result = commandResult(command, args, { cwd, inherit: true });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with ${result.status}.`);
  }
}

async function confirm(question) {
  if (!input.isTTY || !output.isTTY) return false;
  const rl = createInterface({ input, output });
  try {
    const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

export function releaseNotesUrl(root, remote = "origin") {
  const raw = git(root, ["remote", "get-url", remote]).stdout.trim();
  const ssh = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/.exec(raw);
  let pathParts = ssh?.slice(1);
  if (!pathParts) {
    try {
      const url = new URL(raw);
      if (url.hostname !== "github.com") return null;
      pathParts = url.pathname.replace(/^\/+|\.git$/g, "").split("/");
    } catch {
      return null;
    }
  }
  if (pathParts.length !== 2 || pathParts.some((part) => !part)) return null;
  return `https://github.com/${pathParts.join("/")}/releases`;
}

async function runPostUpdateSteps({ root, install, localMigrations, deploy, yes, run, ask }) {
  if (install) run("pnpm", ["install", "--frozen-lockfile"], { cwd: root });
  if (localMigrations) {
    run(process.execPath, ["scripts/setup.mjs", "--local-only", "--quiet"], { cwd: root });
  }

  let deployed = false;
  if (deploy) {
    const proceed =
      yes ||
      (await ask(
        "The local update is complete. Apply remote migrations and deploy both Workers now?",
      ));
    if (proceed) {
      run(process.execPath, ["scripts/setup.mjs", "--quiet"], { cwd: root });
      run("pnpm", ["run", "deploy:runs"], { cwd: root });
      deployed = true;
    }
  }
  return deployed;
}

export async function updateRepository({
  root,
  remote = "origin",
  branch,
  yes = false,
  deploy = false,
  install = true,
  localMigrations = true,
  run = defaultRun,
  ask = confirm,
  log = console.log,
} = {}) {
  ensureStandaloneInstall(root);
  ensureRepository(root);
  assertCleanWorktree(root);

  // A previous run may have merged the new code but failed during install,
  // migrations, or deployment. VERSION already equals the target in that
  // case, so a plain version check would wrongly report "up to date" and
  // never finish the remaining steps. Resume from the pending marker.
  const pending = readPendingUpdate(root);
  if (pending?.targetVersion) {
    let currentVersion = null;
    try {
      currentVersion = readInstalledVersion(root);
    } catch {
      currentVersion = null;
    }
    if (currentVersion === pending.targetVersion) {
      const remoteRef = pending.remoteRef || `${remote}/${pending.branch || "main"}`;
      log(`Resuming incomplete update to ${pending.targetVersion}...`);
      const deployed = await runPostUpdateSteps({
        root,
        install,
        localMigrations,
        deploy,
        yes,
        run,
        ask,
      });
      clearPendingUpdate(root);
      writeUpdateCache(root, {
        checkedAt: new Date().toISOString(),
        currentVersion: pending.targetVersion,
        latestVersion: pending.targetVersion,
        updateAvailable: false,
        newerThanRemote: false,
        remoteRef,
        previousHead: pending.previousHead,
      });
      log(
        deployed
          ? `Updated and deployed Running Log ${pending.targetVersion}.`
          : `Updated local code to ${pending.targetVersion}. Deployed Workers were not changed.`,
      );
      return {
        checkedAt: new Date().toISOString(),
        currentVersion: pending.targetVersion,
        latestVersion: pending.targetVersion,
        updateAvailable: false,
        newerThanRemote: false,
        remoteRef,
        updated: true,
        completedPending: true,
        deployed,
        previousHead: pending.previousHead,
      };
    }
    // The merge never landed (or the user moved past the target manually).
    // Drop the stale marker and run the normal check below.
    clearPendingUpdate(root);
  }

  const info = await checkForUpdates({ root, remote, branch });
  if (!info.updateAvailable) {
    log(
      info.newerThanRemote
        ? `Installed version ${info.currentVersion} is newer than ${info.remoteRef} (${info.latestVersion}).`
        : `Running Log is up to date (${info.currentVersion}).`,
    );
    return { ...info, updated: false, deployed: false };
  }

  const remoteRef = info.remoteRef;
  const ancestor = git(root, ["merge-base", "--is-ancestor", "HEAD", remoteRef], {
    allowFailure: true,
  });
  if (ancestor.status !== 0) {
    throw new Error(
      "The installation has local commits or a diverged branch, so it cannot be fast-forwarded.\n" +
        "No files were changed. Merge or rebase your work manually before updating.",
    );
  }

  const notes = releaseNotesUrl(root, remote);
  log(`Update available: ${info.currentVersion} -> ${info.latestVersion}`);
  if (notes) log(`Release notes: ${notes}`);
  if (!yes && !(await ask(`Install version ${info.latestVersion}?`))) {
    log("Update cancelled. Nothing was changed.");
    return { ...info, updated: false, cancelled: true, deployed: false };
  }

  // Check again immediately before merging. Fetching or reading versions must
  // never be an excuse to overwrite work that appeared while the user decided.
  assertCleanWorktree(root);
  const previousHead = git(root, ["rev-parse", "HEAD"]).stdout.trim();
  // Record the target before merging so a failure in any later step can be
  // resumed by re-running the updater instead of stranding the install.
  writePendingUpdate(root, {
    targetVersion: info.latestVersion,
    remote,
    branch: remoteRef.slice(remote.length + 1),
    remoteRef,
    previousHead,
    deployRequested: deploy,
    startedAt: new Date().toISOString(),
  });
  git(root, ["merge", "--ff-only", remoteRef]);

  const deployed = await runPostUpdateSteps({
    root,
    install,
    localMigrations,
    deploy,
    yes,
    run,
    ask,
  });

  clearPendingUpdate(root);
  writeUpdateCache(root, {
    checkedAt: new Date().toISOString(),
    currentVersion: info.latestVersion,
    latestVersion: info.latestVersion,
    updateAvailable: false,
    newerThanRemote: false,
    remoteRef,
    previousHead,
  });
  log(
    deployed
      ? `Updated and deployed Running Log ${info.latestVersion}.`
      : `Updated local code to ${info.latestVersion}. Deployed Workers were not changed.`,
  );
  return { ...info, updated: true, cancelled: false, deployed, previousHead };
}

export function cachedUpdateNotice(root) {
  if (isGeneratedScaffold(root)) return "";
  const cache = readUpdateCache(root);
  if (!cache?.updateAvailable) return "";
  let installedVersion;
  try {
    installedVersion = readInstalledVersion(root);
  } catch {
    return "";
  }
  // Ignore notices recorded against a different installed version (for
  // example after a manual git pull) and notices that are no longer newer.
  if (cache.currentVersion !== installedVersion) return "";
  if (compareVersions(installedVersion, cache.latestVersion) >= 0) return "";
  return (
    `Running Log ${cache.latestVersion} is available (installed ${cache.currentVersion}).\n` +
    "Run ./tracker.sh update to review and install it."
  );
}

export function scheduleUpdateCheck(root) {
  if (process.env.RUNS_TRACKER_NO_UPDATE_CHECK === "1") return false;
  if (
    isGeneratedScaffold(root) ||
    !fs.existsSync(path.join(root, ".git")) ||
    !isStandaloneInstall(root)
  ) {
    return false;
  }
  let installedVersion;
  try {
    installedVersion = readInstalledVersion(root);
  } catch {
    return false;
  }
  const cache = readUpdateCache(root);
  const attempt = readUpdateAttempt(root);
  const cacheAt = cache?.currentVersion === installedVersion ? Date.parse(cache.checkedAt) : NaN;
  const attemptAt = Date.parse(attempt?.attemptedAt);
  const lastAttempt = Math.max(
    Number.isFinite(cacheAt) ? cacheAt : -Infinity,
    Number.isFinite(attemptAt) ? attemptAt : -Infinity,
  );
  if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < UPDATE_CHECK_INTERVAL_MS) {
    return false;
  }
  // Record the attempt up front so a failed/offline check also throttles to
  // once per day instead of retrying on every tracker invocation.
  try {
    writeUpdateAttempt(root, {
      attemptedAt: new Date().toISOString(),
      currentVersion: installedVersion,
    });
  } catch {
    // best effort; the spawned check still runs
  }
  const child = spawn(
    process.execPath,
    [path.join(root, "scripts", "update.mjs"), "--check", "--quiet"],
    { cwd: root, detached: true, stdio: "ignore" },
  );
  child.unref();
  return true;
}
