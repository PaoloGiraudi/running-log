import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const CREATE = path.join(REPO_ROOT, "packages", "create-runs-tracker", "index.mjs");
const tempDirs = [];

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "runs-scaffold-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: "utf8", ...options });
}

function makeTemplate(base) {
  const template = path.join(base, "template");
  fs.mkdirSync(path.join(template, "scripts", "lib"), { recursive: true });
  fs.writeFileSync(
    path.join(template, "package.json"),
    '{"name":"running-log","private":true,"type":"module"}\n',
  );
  fs.writeFileSync(path.join(template, "VERSION"), "0.1.0\n");
  for (const relative of [
    "scripts/tracker.mjs",
    "scripts/update.mjs",
    "scripts/lib/ansi.mjs",
    "scripts/lib/update.mjs",
  ]) {
    fs.copyFileSync(path.join(REPO_ROOT, relative), path.join(template, relative));
  }
  return template;
}

function makeEnvironment(base) {
  const bin = path.join(base, "bin");
  fs.mkdirSync(bin);
  const pnpm = path.join(bin, "pnpm");
  fs.writeFileSync(
    pnpm,
    '#!/bin/sh\nif [ "$1" = "--version" ]; then\n  echo 11.18.0\n  exit 0\nfi\nexit 99\n',
    { mode: 0o755 },
  );
  return {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
    NO_COLOR: "1",
    RUNS_TRACKER_NO_UPDATE_CHECK: "1",
  };
}

// The generated runs-only template contains these tests but not the workspace
// scaffolding tool itself. The updater unit tests still run there.
void test(
  "generated scaffolds reject release updates with or without a local Git repository",
  { skip: !fs.existsSync(CREATE) },
  () => {
    for (const noGit of [false, true]) {
      const base = tempDir();
      const template = makeTemplate(base);
      const target = path.join(base, noGit ? "without-git" : "with-git");
      const env = makeEnvironment(base);
      const args = [CREATE, target, "--template", template, "--no-install", "--no-setup"];
      if (noGit) args.push("--no-git");
      const created = run(process.execPath, args, { cwd: base, env });
      assert.equal(
        created.status,
        0,
        `scaffold failed\nstdout: ${created.stdout}\nstderr: ${created.stderr}`,
      );
      assert.equal(fs.existsSync(path.join(target, ".runs-tracker-scaffold")), true);
      assert.equal(fs.existsSync(path.join(target, ".git")), !noGit);

      const checked = run(
        process.execPath,
        [path.join(target, "scripts", "tracker.mjs"), "update", "--check"],
        {
          cwd: target,
          env,
        },
      );
      assert.equal(checked.status, 1);
      assert.match(checked.stderr, /generated scaffold.*update is not supported/);
      assert.match(checked.stderr, /https:\/\/github\.com\/PaoloGiraudi\/running-log#quick-start/);
      assert.doesNotMatch(checked.stderr, /not a git repository|origin/);
      assert.equal(fs.existsSync(path.join(target, ".runs-tracker")), false);
    }
  },
);
