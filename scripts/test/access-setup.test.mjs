import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const API_MOCK = path.join(HERE, "access-setup-api-mock.mjs");
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const DOMAIN = "runs.example.com";
const tempDirs = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fixture(policies, { fresh = false, templates = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "runs-access-setup-"));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "runs-dashboard"), { recursive: true });
  fs.copyFileSync(
    path.join(REPO_ROOT, "scripts", "access-setup.mjs"),
    path.join(root, "scripts", "access-setup.mjs"),
  );
  fs.copyFileSync(
    path.join(REPO_ROOT, "scripts", "lib", "config.mjs"),
    path.join(root, "scripts", "lib", "config.mjs"),
  );

  const configFile = path.join(root, "apps", "runs-dashboard", "wrangler.jsonc");
  const configText = `{
  "routes": [{ "pattern": "${DOMAIN}", "custom_domain": true }],
  "vars": {
    "ACCESS_TEAM_DOMAIN": "",
    "ACCESS_AUD": ""
  },
  "d1_databases": [{ "database_name": "runs", "database_id": "" }]
}
`;
  if (templates) {
    fs.mkdirSync(path.join(root, "apps", "fitotrack-ingest"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "apps", "runs-dashboard", "wrangler.template.jsonc"),
      configText,
    );
    fs.writeFileSync(
      path.join(root, "apps", "fitotrack-ingest", "wrangler.template.toml"),
      `[vars]\nDISPLAY_TZ = "UTC"\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "runs"\ndatabase_id = ""\n`,
    );
  } else {
    fs.writeFileSync(configFile, configText);
  }
  const app = { id: "app-1", aud: "aud-app-1-1234567890", domain: DOMAIN };
  const state = {
    account: ACCOUNT,
    team: "fixture.cloudflareaccess.com",
    idps: [{ id: "otp-1", type: "onetimepin" }],
    apps: fresh ? [] : [app],
    policies: fresh ? {} : { "app-1": policies },
    nextPolicyId: 2,
  };
  const stateFile = path.join(root, "api-state.json");
  const callsFile = path.join(root, "api-calls.jsonl");
  fs.writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
  fs.writeFileSync(callsFile, "");

  return {
    root,
    configFile,
    stateFile,
    callsFile,
    run(args) {
      return spawnSync(
        process.execPath,
        [
          "--import",
          API_MOCK,
          path.join(root, "scripts", "access-setup.mjs"),
          "--account",
          ACCOUNT,
          "--team",
          "fixture",
          ...args,
        ],
        {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            CLOUDFLARE_API_TOKEN: "test-token",
            ACCESS_SETUP_TEST_STATE: stateFile,
            ACCESS_SETUP_TEST_CALLS: callsFile,
          },
        },
      );
    },
  };
}

function readState(f) {
  return JSON.parse(fs.readFileSync(f.stateFile, "utf8"));
}

function readCalls(f) {
  const text = fs.readFileSync(f.callsFile, "utf8");
  return text ? text.trim().split("\n").map(JSON.parse) : [];
}

function emailInclude(...emails) {
  return emails.map((email) => ({ email: { email } }));
}

void test("explicit emails replace one existing allow policy idempotently", () => {
  const exclude = [{ email: { email: "blocked@example.com" } }];
  const require = [{ country: { country_code: "US" } }];
  const f = fixture([
    {
      id: "policy-1",
      name: "Allow owners",
      decision: "allow",
      include: [
        ...emailInclude("stale@example.com"),
        { email_domain: { domain: "stale.example" } },
      ],
      exclude,
      require,
      isolation_required: true,
      precedence: 1,
      session_duration: "12h",
    },
  ]);

  for (let run = 0; run < 2; run++) {
    const result = f.run(["--emails", "new@example.com, second@example.com"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /policy: updated allow "Allow owners"/);
  }

  const state = readState(f);
  assert.equal(state.apps.length, 1);
  assert.equal(state.policies["app-1"].length, 1);
  const policy = state.policies["app-1"][0];
  assert.deepEqual(policy.include, emailInclude("new@example.com", "second@example.com"));
  assert.deepEqual(policy.exclude, exclude);
  assert.deepEqual(policy.require, require);
  assert.equal(policy.isolation_required, true);
  assert.equal(policy.session_duration, "12h");

  const calls = readCalls(f);
  const updates = calls.filter((call) => call.method === "PUT");
  assert.equal(updates.length, 2);
  for (const update of updates) {
    assert.equal(
      update.pathname,
      `/client/v4/accounts/${ACCOUNT}/access/apps/app-1/policies/policy-1`,
    );
    assert.deepEqual(update.body.include, emailInclude("new@example.com", "second@example.com"));
    assert.deepEqual(update.body.exclude, exclude);
    assert.deepEqual(update.body.require, require);
  }
  assert.equal(
    calls.some((call) => call.method === "POST" && call.pathname.endsWith("/apps/app-1/policies")),
    false,
  );
  const config = fs.readFileSync(f.configFile, "utf8");
  assert.match(config, /"ACCESS_TEAM_DOMAIN": "fixture\.cloudflareaccess\.com"/);
  assert.match(config, /"ACCESS_AUD": "aud-app-1-1234567890"/);
});

void test("an explicitly empty email list fails instead of preserving stale authorization", () => {
  const f = fixture([
    {
      id: "policy-1",
      name: "Allow owners",
      decision: "allow",
      include: emailInclude("stale@example.com"),
    },
  ]);
  const configBefore = fs.readFileSync(f.configFile, "utf8");

  const result = f.run(["--emails", " , "]);

  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /contains no email addresses/);
  assert.equal(fs.readFileSync(f.configFile, "utf8"), configBefore);
  assert.deepEqual(readCalls(f), []);
});

void test("dry-run previews an allow update without changing API state or config", () => {
  const f = fixture([
    {
      id: "policy-1",
      name: "Allow owners",
      decision: "allow",
      include: emailInclude("stale@example.com"),
    },
  ]);
  const configBefore = fs.readFileSync(f.configFile, "utf8");
  const stateBefore = fs.readFileSync(f.stateFile, "utf8");

  const result = f.run(["--emails", "new@example.com", "--dry-run"]);

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /would update allow policy "Allow owners" for new@example\.com/);
  assert.equal(fs.readFileSync(f.configFile, "utf8"), configBefore);
  assert.equal(fs.readFileSync(f.stateFile, "utf8"), stateBefore);
  assert.ok(readCalls(f).every((call) => call.method === "GET"));
});

const ambiguousPolicies = {
  "multiple allow policies": [
    { id: "policy-1", name: "Owners", decision: "allow", include: [] },
    { id: "policy-2", name: "Other owners", decision: "allow", include: [] },
  ],
  "an extra bypass policy": [
    { id: "policy-1", name: "Owners", decision: "allow", include: [] },
    { id: "policy-2", name: "Health check", decision: "bypass", include: [] },
  ],
  "an extra service auth policy": [
    { id: "policy-1", name: "Owners", decision: "allow", include: [] },
    { id: "policy-2", name: "Automation", decision: "service_auth", include: [] },
  ],
  "a non-allow policy without an allow policy": [
    { id: "policy-1", name: "Deny guests", decision: "deny", include: [] },
  ],
};

for (const [label, policies] of Object.entries(ambiguousPolicies)) {
  void test(`explicit emails abort for ${label} before changing policies or config`, () => {
    const f = fixture(policies);
    const configBefore = fs.readFileSync(f.configFile, "utf8");
    const stateBefore = fs.readFileSync(f.stateFile, "utf8");

    const result = f.run(["--emails", "new@example.com"]);

    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /cannot safely reconcile the attached policies/);
    assert.match(result.stderr, /Manually reconcile/);
    assert.match(result.stderr, /wrangler\.jsonc was not wired/);
    assert.equal(fs.readFileSync(f.configFile, "utf8"), configBefore);
    assert.equal(fs.readFileSync(f.stateFile, "utf8"), stateBefore);
    assert.ok(readCalls(f).every((call) => call.method === "GET"));
  });
}

void test("ambiguous standalone policies abort before rendering local config", () => {
  const f = fixture(
    [
      { id: "policy-1", name: "Owners", decision: "allow", include: [] },
      { id: "policy-2", name: "Public", decision: "bypass", include: [] },
    ],
    { templates: true },
  );
  const stateBefore = fs.readFileSync(f.stateFile, "utf8");

  const result = f.run(["--emails", "new@example.com"]);

  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /cannot safely reconcile/);
  assert.equal(fs.existsSync(f.configFile), false);
  assert.equal(
    fs.existsSync(path.join(f.root, "apps", "fitotrack-ingest", "wrangler.toml")),
    false,
  );
  assert.equal(fs.existsSync(path.join(f.root, ".runs-tracker", "config.json")), false);
  assert.equal(fs.readFileSync(f.stateFile, "utf8"), stateBefore);
  assert.ok(readCalls(f).every((call) => call.method === "GET"));
});

void test("a fresh application still gets its application and allow policy", () => {
  const f = fixture([], { fresh: true, templates: true });

  const result = f.run(["--emails", "owner@example.com"]);

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /created Access application for runs\.example\.com/);
  assert.match(result.stdout, /policy: created allow for owner@example\.com/);
  const state = readState(f);
  assert.equal(state.apps.length, 1);
  assert.equal(state.apps[0].domain, DOMAIN);
  assert.deepEqual(state.policies["app-1"], [
    {
      id: "policy-2",
      name: "Allow owners",
      decision: "allow",
      include: emailInclude("owner@example.com"),
    },
  ]);
  const config = fs.readFileSync(f.configFile, "utf8");
  assert.match(config, /"ACCESS_TEAM_DOMAIN": "fixture\.cloudflareaccess\.com"/);
  assert.match(config, /"ACCESS_AUD": "aud-app-1-1234567890"/);
});
