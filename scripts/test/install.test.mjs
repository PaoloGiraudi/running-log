import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INSTALL_SH = path.resolve(HERE, "../../install.sh");
const tempDirs = [];

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: "utf8", ...options });
}

function requireOk(result, message) {
  assert.equal(result.status, 0, `${message}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
}

function makeStandaloneSource(base) {
  const source = path.join(base, "runs-tracker-origin");
  fs.mkdirSync(path.join(source, "scripts"), { recursive: true });
  run("git", ["init", "-b", "main"], { cwd: source });
  run("git", ["config", "user.email", "test@example.com"], { cwd: source });
  run("git", ["config", "user.name", "Test User"], { cwd: source });
  fs.writeFileSync(path.join(source, "package.json"), '{"name":"runs-tracker","private":true}\n');
  // The shell installer only needs to hand off to this file after cloning. The
  // real setup logic is tested elsewhere without invoking pnpm or Cloudflare.
  fs.writeFileSync(
    path.join(source, "scripts", "install.mjs"),
    'import fs from "node:fs"; fs.writeFileSync("installer-ran", process.argv.slice(2).join(" "));\n',
  );
  run("git", ["add", "."], { cwd: source });
  run("git", ["commit", "-m", "fixture"], { cwd: source });
  return source;
}

void test("the curl entry clones a standalone repository and invokes its installer", () => {
  const base = tempDir("runs-install-");
  const source = makeStandaloneSource(base);
  const scriptDir = path.join(base, "download");
  const target = path.join(base, "my-runs");
  fs.mkdirSync(scriptDir);
  const script = path.join(scriptDir, "install.sh");
  fs.copyFileSync(INSTALL_SH, script);

  // No RUNS_TRACKER_REF: the installer must clone the repository default
  // branch instead of assuming a branch name.
  const env = { ...process.env, RUNS_TRACKER_REPO: source };
  delete env.RUNS_TRACKER_REF;
  delete env.RUNS_TRACKER_DIR;
  const result = run("sh", [script, target, "--local", "--no-run"], {
    cwd: scriptDir,
    env,
  });
  requireOk(result, "installer should clone and hand off");
  assert.equal(fs.existsSync(path.join(target, ".git")), true);
  assert.equal(fs.readFileSync(path.join(target, "installer-ran"), "utf8"), "--local --no-run");
});

void test("the installer refuses a non-empty target without changing it", () => {
  const base = tempDir("runs-install-");
  const source = makeStandaloneSource(base);
  const scriptDir = path.join(base, "download");
  const target = path.join(base, "existing");
  fs.mkdirSync(scriptDir);
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, "keep.txt"), "do not touch\n");
  const script = path.join(scriptDir, "install.sh");
  fs.copyFileSync(INSTALL_SH, script);

  const result = run("sh", [script, target], {
    cwd: scriptDir,
    env: { ...process.env, RUNS_TRACKER_REPO: source, RUNS_TRACKER_REF: "main" },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not empty/);
  assert.equal(fs.readFileSync(path.join(target, "keep.txt"), "utf8"), "do not touch\n");
  assert.equal(fs.existsSync(path.join(target, ".git")), false);
});
