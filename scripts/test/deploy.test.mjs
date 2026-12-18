import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const tempDirs = [];

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "runs-deploy-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function makeDeployFixture(failStep = "") {
  const root = tempDir();
  const bin = path.join(root, "bin");
  const commandLog = path.join(root, "commands.jsonl");
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "fitotrack-ingest"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "runs-dashboard"), { recursive: true });
  fs.mkdirSync(bin);
  fs.copyFileSync(
    path.join(REPO_ROOT, "scripts", "deploy.mjs"),
    path.join(root, "scripts", "deploy.mjs"),
  );
  fs.copyFileSync(
    path.join(REPO_ROOT, "scripts", "lib", "ansi.mjs"),
    path.join(root, "scripts", "lib", "ansi.mjs"),
  );
  fs.writeFileSync(
    path.join(root, "apps", "fitotrack-ingest", ".dev.vars"),
    "ENDPOINT_TOKEN=test-token\n",
  );
  fs.writeFileSync(
    path.join(root, "apps", "fitotrack-ingest", "wrangler.toml"),
    'database_id = "12345678-1234-1234-1234-123456789abc"\n',
  );
  fs.writeFileSync(
    path.join(root, "apps", "runs-dashboard", "wrangler.jsonc"),
    '{"routes":[{"pattern":"runs.example.com"}],"vars":{"ACCESS_TEAM_DOMAIN":"team.cloudflareaccess.com"}}\n',
  );

  // A local pnpm stand-in makes the real deploy script controllable without
  // building, accessing Cloudflare, or relying on the network.
  const pnpm = path.join(bin, "pnpm");
  fs.writeFileSync(
    pnpm,
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.COMMAND_LOG, JSON.stringify(args) + "\\n");
const command = args.join(" ");
const failure = process.env.FAIL_STEP;
let status = 0;
if (command === "exec wrangler deploy") {
  console.log("https://fitotrack-ingest.test.workers.dev");
  if (failure === "ingest") status = 1;
} else if (command === "exec wrangler secret put ENDPOINT_TOKEN") {
  if (failure === "secret") status = 1;
} else if (command === "run deploy:runs-dashboard") {
  if (failure === "dashboard") status = 1;
} else {
  status = 98;
}
if (args.includes("secret")) {
  process.stdin.resume();
  process.stdin.on("end", () => { process.exitCode = status; });
} else {
  process.exit(status);
}
`,
    { mode: 0o755 },
  );

  const result = spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs")], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
      COMMAND_LOG: commandLog,
      FAIL_STEP: failStep,
      NO_COLOR: "1",
    },
  });
  const commands = fs.existsSync(commandLog)
    ? fs
        .readFileSync(commandLog, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line).join(" "))
    : [];
  return { result, commands };
}

void test("a successful deploy runs the ingest, secret, and dashboard steps", () => {
  const { result, commands } = makeDeployFixture();
  assert.equal(result.status, 0, `stdout: ${result.stdout}\nstderr: ${result.stderr}`);
  assert.deepEqual(commands, [
    "exec wrangler deploy",
    "exec wrangler secret put ENDPOINT_TOKEN",
    "run deploy:runs-dashboard",
  ]);
  assert.match(result.stdout, /deployed\./);
});

void test("a failed secret push stops before the dashboard deploy", () => {
  const { result, commands } = makeDeployFixture("secret");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could not push ENDPOINT_TOKEN/);
  assert.deepEqual(commands, ["exec wrangler deploy", "exec wrangler secret put ENDPOINT_TOKEN"]);
  assert.doesNotMatch(result.stdout, /deployed\./);
});

void test("a failed dashboard deploy returns failure instead of a success summary", () => {
  const { result, commands } = makeDeployFixture("dashboard");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /dashboard deploy failed; the ingest Worker is already live/);
  assert.deepEqual(commands, [
    "exec wrangler deploy",
    "exec wrangler secret put ENDPOINT_TOKEN",
    "run deploy:runs-dashboard",
  ]);
  assert.doesNotMatch(result.stdout, /deployed\./);
});
