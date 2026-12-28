import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { configPaths } from "../lib/config.mjs";
import { createPlan, renderPlan } from "../lib/plan.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const tempDirs = [];

function tempRoot(prefix = "runs-plan-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function writeTemplateFixture(root) {
  const paths = configPaths(root);
  fs.mkdirSync(path.dirname(paths.dashboardTemplate), { recursive: true });
  fs.mkdirSync(path.dirname(paths.ingestTemplate), { recursive: true });
  fs.mkdirSync(path.join(root, "migrations", "runs"), { recursive: true });
  fs.writeFileSync(
    paths.dashboardTemplate,
    `{
  "routes": [{ "pattern": "runs.example.com", "custom_domain": true }],
  "vars": { "ACCESS_TEAM_DOMAIN": "", "ACCESS_AUD": "", "DEFAULT_SHOE_TARGET_KM": "700" },
  "d1_databases": [{ "database_name": "runs", "database_id": "" }]
}
`,
  );
  fs.writeFileSync(
    paths.ingestTemplate,
    `[vars]
DISPLAY_TZ = "UTC"

[[d1_databases]]
binding = "DB"
database_name = "runs"
database_id = ""
`,
  );
  fs.writeFileSync(path.join(root, "migrations", "runs", "0001_init.sql"), "-- synthetic\n");
}

function copyScripts(root) {
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  for (const entry of ["setup.mjs", "create.mjs", "install.mjs", "deploy.mjs", "lib"]) {
    fs.cpSync(path.join(REPO_ROOT, "scripts", entry), path.join(root, "scripts", entry), {
      recursive: true,
    });
  }
}

function assertNoLocalWrites(root) {
  const paths = configPaths(root);
  assert.equal(fs.existsSync(paths.dashboard), false);
  assert.equal(fs.existsSync(paths.ingest), false);
  assert.equal(fs.existsSync(paths.state), false);
  assert.equal(fs.existsSync(path.join(root, "apps", "fitotrack-ingest", ".dev.vars")), false);
  assert.equal(fs.existsSync(path.join(root, "apps", "runs-dashboard", ".dev.vars")), false);
}

void test("local dry-run plan lists every local action and writes nothing", async () => {
  const root = tempRoot();
  writeTemplateFixture(root);

  const plan = await createPlan({
    root,
    localOnly: true,
    timezone: "UTC",
    run: () => {
      throw new Error("local-only plan must not run any cloud command");
    },
  });

  assert.equal(plan.cloud, null);
  assert.deepEqual(plan.blockers, []);
  assert.equal(plan.local.token, "generate ENDPOINT_TOKEN");
  assert.equal(plan.local.dashboardVars, "write dev login overrides");
  assert.match(plan.local.migrations, /1 local migration \(0001_init\.sql\)/);
  assertNoLocalWrites(root);

  const rendered = renderPlan(plan);
  assert.match(rendered, /Plan \(dry run\) - no changes/);
  assert.match(rendered, /url\s+runs\.example\.com/);
  assert.match(rendered, /shoe target\s+700 km/);
  assert.match(rendered, /local D1 "runs": create or reuse/);
  assert.match(rendered, /skipped \(--local-only\)/);
  assert.match(rendered, /No changes made\./);
});

void test("cloud dry-run plan performs only read-only checks and reports reuse/create", async () => {
  const root = tempRoot();
  writeTemplateFixture(root);
  const account = "0123456789abcdef0123456789abcdef";
  const calls = [];
  const run = (command, args) => {
    calls.push([command, ...args].join(" "));
    if (command === "pnpm" && args.join(" ") === "exec wrangler whoami") {
      return {
        ok: true,
        stdout: `You are logged in.\nemail: runner@example.com\naccount: ${account}\n`,
        stderr: "",
      };
    }
    if (command === "terraform" && args.join(" ") === "version") {
      return { ok: true, stdout: "Terraform v1.14.0", stderr: "" };
    }
    if (command === "pnpm" && args.join(" ") === "exec wrangler d1 list --json") {
      return {
        ok: true,
        stdout: JSON.stringify([{ name: "runs", uuid: "11111111-2222-3333-4444-555555555555" }]),
        stderr: "",
      };
    }
    throw new Error(`unexpected command: ${command} ${args.join(" ")}`);
  };
  const fetchImpl = async (url, init = {}) => {
    assert.equal(init.method ?? "GET", "GET");
    assert.match(init.headers.Authorization, /^Bearer test-token$/);
    const pathname = new URL(url).pathname;
    let result;
    if (pathname === `/client/v4/accounts/${account}/access/organizations`) {
      result = { auth_domain: "demo-team.cloudflareaccess.com" };
    } else if (pathname === `/client/v4/accounts/${account}/access/identity_providers`) {
      result = [];
    } else if (pathname === `/client/v4/accounts/${account}/access/apps`) {
      result = [{ id: "app-1", domain: "runs.example.com" }];
    } else if (pathname === `/client/v4/accounts/${account}/access/apps/app-1/policies`) {
      result = [{ decision: "allow", name: "Allow owners" }];
    } else if (pathname === "/client/v4/zones") {
      result = [{ id: "zone-1", name: "example.com", status: "active" }];
    } else {
      throw new Error(`unexpected API call: ${url}`);
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, result }),
    };
  };

  const plan = await createPlan({
    root,
    domain: "runs.example.com",
    emails: ["runner@example.com"],
    env: { CLOUDFLARE_API_TOKEN: "test-token" },
    run,
    fetchImpl,
  });

  assert.deepEqual(
    calls.sort((a, b) => a.localeCompare(b)),
    ["pnpm exec wrangler d1 list --json", "pnpm exec wrangler whoami", "terraform version"],
  );
  assert.ok(!calls.some((call) => /create|migrate|apply|secret|deploy/i.test(call)));
  assertNoLocalWrites(root);

  assert.equal(plan.cloud.session.loggedIn, true);
  assert.equal(plan.cloud.session.accountId, account);
  assert.equal(plan.cloud.session.token, true);
  assert.equal(plan.cloud.database.action, "reuse");
  assert.equal(plan.cloud.database.id, "11111111-2222-3333-4444-555555555555");
  assert.equal(plan.cloud.zone.status, "ok");
  assert.equal(plan.cloud.zone.name, "example.com");
  assert.equal(plan.cloud.access.teamDomain, "demo-team.cloudflareaccess.com");
  assert.equal(plan.cloud.access.idp.action, "create");
  assert.deepEqual(
    plan.cloud.access.apps.map((app) => [app.key, app.action]),
    [
      ["dashboard", "reuse"],
      ["manifest", "create"],
      ["icons", "create"],
    ],
  );
  assert.equal(plan.cloud.access.apps[0].policyAction, "reuse");
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.warnings, []);

  const rendered = renderPlan(plan);
  assert.match(rendered, /zone validated/);
  assert.match(rendered, /runs - reuse existing/);
  assert.match(rendered, /One-time PIN - create/);
  assert.match(rendered, /app\s+runs\.example\.com - reuse existing/);
  assert.match(rendered, /allow policy: reuse existing/);
  assert.match(rendered, /deployment\s+skipped/);
});

void test("cloud dry-run plan reports missing credentials offline without network calls", async () => {
  const root = tempRoot();
  writeTemplateFixture(root);
  const calls = [];
  const plan = await createPlan({
    root,
    domain: "runs.example.com",
    emails: ["you@example.com"],
    env: {},
    run: (command, args) => {
      calls.push([command, ...args].join(" "));
      return { ok: false, stdout: "", stderr: "not available" };
    },
    fetchImpl: async () => {
      throw new Error("offline plan must not call the API");
    },
  });

  assert.deepEqual(calls, ["pnpm exec wrangler whoami", "terraform version"]);
  assert.ok(plan.blockers.some((line) => /Cloudflare login not detected/.test(line)));
  assert.ok(plan.blockers.some((line) => /CLOUDFLARE_API_TOKEN is not set/.test(line)));
  assert.ok(plan.blockers.some((line) => /Terraform is not installed/.test(line)));
  assert.ok(plan.warnings.some((line) => /Zone not validated/.test(line)));
  assert.equal(plan.cloud.database.action, "create-or-reuse-once-logged-in");
  assert.deepEqual(
    plan.cloud.access.apps.map((app) => app.action),
    ["planned", "planned", "planned"],
  );
  assertNoLocalWrites(root);

  const rendered = renderPlan(plan);
  assert.match(rendered, /✖ Cloudflare login not detected/);
  assert.match(rendered, /planned \(state not checked\)/);
});

void test("setup --dry-run --local-only prints a plan and writes no files", () => {
  const root = tempRoot();
  writeTemplateFixture(root);
  copyScripts(root);
  const result = spawnSync(
    process.execPath,
    ["scripts/setup.mjs", "--dry-run", "--local-only", "--tz", "UTC"],
    { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Plan \(dry run\) - no changes/);
  assert.match(result.stdout, /apply 1 local migration \(0001_init\.sql\)/);
  assert.match(result.stdout, /No changes made\./);
  assertNoLocalWrites(root);
});

void test(
  "create --yes --dry-run prints the plan and changes nothing even without credentials",
  { skip: process.platform === "win32" },
  () => {
    const root = tempRoot();
    writeTemplateFixture(root);
    copyScripts(root);
    const bin = path.join(root, "fake-bin");
    fs.mkdirSync(bin);
    // Fail login/terraform so the test stays offline and deterministic.
    for (const name of ["pnpm", "terraform"]) {
      const file = path.join(bin, name);
      fs.writeFileSync(file, "#!/bin/sh\nexit 1\n");
      fs.chmodSync(file, 0o755);
    }
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      NO_COLOR: "1",
    };
    delete env.CLOUDFLARE_API_TOKEN;
    delete env.CLOUDFLARE_ACCOUNT_ID;
    const result = spawnSync(
      process.execPath,
      [
        "scripts/create.mjs",
        "--yes",
        "--dry-run",
        "--domain",
        "runs.example.com",
        "--emails",
        "you@example.com",
        "--tz",
        "UTC",
      ],
      { cwd: root, encoding: "utf8", env },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Plan \(dry run\) - no changes/);
    assert.match(result.stdout, /you@example\.com/);
    assert.match(result.stdout, /Cloudflare login not detected/);
    assert.match(result.stdout, /No changes made\./);
    assertNoLocalWrites(root);
  },
);
