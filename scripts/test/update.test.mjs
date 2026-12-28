import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import {
  cachedUpdateNotice,
  checkForUpdates,
  compareVersions,
  git,
  readPendingUpdate,
  readUpdateCache,
  scheduleUpdateCheck,
  updateRepository,
  writeUpdateCache,
} from "../lib/update.mjs";

const tempDirs = [];

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(" ")} failed:\n${result.stderr || result.stdout}`,
  );
  return result.stdout.trim();
}

function configureGit(cwd) {
  run("git", ["config", "user.email", "test@example.com"], cwd);
  run("git", ["config", "user.name", "Test User"], cwd);
}

function commitFile(cwd, name, contents, message) {
  fs.writeFileSync(path.join(cwd, name), contents);
  run("git", ["add", name], cwd);
  run("git", ["commit", "-m", message], cwd);
  return run("git", ["rev-parse", "HEAD"], cwd);
}

function cloneFixture() {
  const base = tempDir("runs-update-");
  const source = path.join(base, "source");
  const install = path.join(base, "install");
  fs.mkdirSync(source);
  run("git", ["init", "-b", "main"], source);
  configureGit(source);
  commitFile(source, "VERSION", "0.1.0\n", "initial release");
  commitFile(source, "package.json", '{"name":"runs-tracker","private":true}\n', "manifest");
  run("git", ["clone", source, install], base);
  configureGit(install);
  return { base, source, install };
}

void test("version comparison handles normal and prerelease releases", () => {
  assert.equal(compareVersions("0.1.0", "0.2.0"), -1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("1.0.0", "1.0.0-rc.1"), 1);
  assert.equal(compareVersions("1.0.0-rc.1", "1.0.0-rc.2"), -1);
  assert.equal(compareVersions("1.0.0-rc.10", "1.0.0-rc.2"), 1);
  assert.throws(() => compareVersions("latest", "1.0.0"), /Invalid version/);
});

void test("option-like remote and branch values are rejected before Git runs", async () => {
  const { install } = cloneFixture();
  await assert.rejects(
    checkForUpdates({ root: install, branch: "--upload-pack=evil" }),
    /Invalid branch/,
  );
  await assert.rejects(checkForUpdates({ root: install, remote: "--help" }), /Invalid remote/);
});

void test("check fetches only VERSION metadata and reports an update", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  const before = git(install, ["rev-parse", "HEAD"]).stdout.trim();

  const info = await checkForUpdates({ root: install });

  assert.equal(info.currentVersion, "0.1.0");
  assert.equal(info.latestVersion, "0.2.0");
  assert.equal(info.updateAvailable, true);
  assert.equal(git(install, ["rev-parse", "HEAD"]).stdout.trim(), before);
  assert.equal(readUpdateCache(install).latestVersion, "0.2.0");
});

void test("update fast-forwards, preserves ignored files, and does not deploy by default", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  fs.writeFileSync(path.join(install, ".dev.vars"), "ENDPOINT_TOKEN=local-secret\n");
  const cache = path.join(install, ".runs-tracker", "update-check.json");
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, "{}\n");
  const invocations = [];
  const logs = [];
  const result = await updateRepository({
    root: install,
    yes: true,
    run: (command, args) => invocations.push([command, ...args]),
    ask: async () => {
      throw new Error("should not prompt with --yes");
    },
    log: (message) => logs.push(message),
  });

  assert.equal(result.updated, true);
  assert.equal(result.deployed, false);
  assert.equal(fs.readFileSync(path.join(install, "VERSION"), "utf8").trim(), "0.2.0");
  assert.equal(
    git(install, ["rev-parse", "HEAD"]).stdout.trim(),
    run("git", ["rev-parse", "HEAD"], source),
  );
  assert.equal(
    fs.readFileSync(path.join(install, ".dev.vars"), "utf8"),
    "ENDPOINT_TOKEN=local-secret\n",
  );
  assert.equal(fs.existsSync(cache), true);
  assert.deepEqual(invocations, [
    ["pnpm", "install", "--frozen-lockfile"],
    [process.execPath, "scripts/setup.mjs", "--local-only", "--quiet"],
  ]);
  assert.ok(!logs.join("\n").includes("local-secret"));
});

void test("a failed post-update step can be resumed on rerun", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  let installAttempts = 0;
  const invocations = [];
  const runStep = (command, args) => {
    invocations.push([command, ...args]);
    if (args.includes("--frozen-lockfile")) {
      installAttempts++;
      if (installAttempts === 1) throw new Error("simulated install failure");
    }
  };

  await assert.rejects(
    updateRepository({ root: install, yes: true, run: runStep, log: () => {} }),
    /simulated install failure/,
  );
  // The merge already landed, so VERSION is new but the update is unfinished.
  assert.equal(fs.readFileSync(path.join(install, "VERSION"), "utf8").trim(), "0.2.0");
  assert.equal(readPendingUpdate(install).targetVersion, "0.2.0");

  const result = await updateRepository({
    root: install,
    yes: true,
    run: runStep,
    log: () => {},
  });
  assert.equal(result.updated, true);
  assert.equal(result.completedPending, true);
  assert.equal(result.deployed, false);
  assert.equal(installAttempts, 2);
  assert.equal(readPendingUpdate(install), null);
  assert.ok(
    invocations.some(
      (entry) => entry.slice(1).join(" ") === "scripts/setup.mjs --local-only --quiet",
    ),
  );
});

void test("dirty tracked files stop an update before fetching or changing them", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  fs.appendFileSync(path.join(install, "package.json"), "\n");
  const before = git(install, ["rev-parse", "HEAD"]).stdout.trim();

  await assert.rejects(
    updateRepository({ root: install, yes: true, run: () => {} }),
    /Local tracked changes were found/,
  );
  assert.equal(git(install, ["rev-parse", "HEAD"]).stdout.trim(), before);
  assert.equal(fs.readFileSync(path.join(install, "VERSION"), "utf8").trim(), "0.1.0");
  assert.match(fs.readFileSync(path.join(install, "package.json"), "utf8"), /\n$/);
});

void test("local commits that diverge are never rebased or overwritten", async () => {
  const { source, install } = cloneFixture();
  const localHead = commitFile(install, "local.txt", "mine\n", "local work");
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");

  await assert.rejects(
    updateRepository({ root: install, yes: true, run: () => {} }),
    /cannot be fast-forwarded/,
  );
  assert.equal(git(install, ["rev-parse", "HEAD"]).stdout.trim(), localHead);
  assert.equal(fs.readFileSync(path.join(install, "local.txt"), "utf8"), "mine\n");
});

void test("declining the prompt leaves the code unchanged", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  const before = git(install, ["rev-parse", "HEAD"]).stdout.trim();
  const result = await updateRepository({
    root: install,
    ask: async () => false,
    run: () => assert.fail("must not run install or migrations after cancelling"),
    log: () => {},
  });

  assert.equal(result.updated, false);
  assert.equal(result.cancelled, true);
  assert.equal(git(install, ["rev-parse", "HEAD"]).stdout.trim(), before);
});

void test("update without --deploy never invokes remote setup or deployment", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  const invoked = [];
  await updateRepository({
    root: install,
    yes: true,
    run: (command, args) => invoked.push([command, args]),
    log: () => {},
  });
  assert.ok(!invoked.some(([, args]) => args.includes("deploy:runs")));
  assert.ok(!invoked.some(([, args]) => args.join(" ") === "scripts/setup.mjs --quiet"));
});

void test("an explicitly requested deployment applies remote setup and deploys", async () => {
  const { source, install } = cloneFixture();
  commitFile(source, "VERSION", "0.2.0\n", "release 0.2.0");
  const invoked = [];
  const result = await updateRepository({
    root: install,
    yes: true,
    deploy: true,
    run: (command, args) => invoked.push([command, ...args]),
    log: () => {},
  });
  assert.equal(result.updated, true);
  assert.equal(result.deployed, true);
  assert.deepEqual(invoked.slice(2), [
    [process.execPath, "scripts/setup.mjs", "--quiet"],
    ["pnpm", "run", "deploy:runs"],
  ]);
});

void test("generated scaffolds never fetch, schedule, or display release updates", async () => {
  const root = tempDir("runs-scaffold-guard-");
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"running-log"}\n');
  fs.writeFileSync(path.join(root, "VERSION"), "0.1.0\n");
  fs.writeFileSync(path.join(root, ".runs-tracker-scaffold"), "generated-scaffold\n");

  await assert.rejects(checkForUpdates({ root }), /generated scaffold.*not supported/);
  await assert.rejects(
    updateRepository({
      root,
      yes: true,
      run: () => assert.fail("a scaffold update must not run post-update steps"),
    }),
    /generated scaffold.*not supported/,
  );

  const previousSetting = process.env.RUNS_TRACKER_NO_UPDATE_CHECK;
  delete process.env.RUNS_TRACKER_NO_UPDATE_CHECK;
  try {
    assert.equal(scheduleUpdateCheck(root), false);
  } finally {
    if (previousSetting === undefined) delete process.env.RUNS_TRACKER_NO_UPDATE_CHECK;
    else process.env.RUNS_TRACKER_NO_UPDATE_CHECK = previousSetting;
  }
  assert.equal(fs.existsSync(path.join(root, ".runs-tracker")), false);

  writeUpdateCache(root, {
    currentVersion: "0.1.0",
    latestVersion: "0.2.0",
    updateAvailable: true,
  });
  assert.equal(cachedUpdateNotice(root), "");
});

void test("a cached notice is shown only for an available newer version", () => {
  const root = tempDir("runs-cache-");
  fs.writeFileSync(path.join(root, "VERSION"), "0.1.0\n");
  writeUpdateCache(root, {
    currentVersion: "0.1.0",
    latestVersion: "0.2.0",
    updateAvailable: true,
  });
  assert.match(cachedUpdateNotice(root), /0\.2\.0 is available.*\.\/tracker\.sh update/s);
  // A manual update to the cached target makes the notice stale.
  fs.writeFileSync(path.join(root, "VERSION"), "0.2.0\n");
  assert.equal(cachedUpdateNotice(root), "");
  writeUpdateCache(root, {
    currentVersion: "0.2.0",
    latestVersion: "0.2.0",
    updateAvailable: false,
  });
  assert.equal(cachedUpdateNotice(root), "");
});
