import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import {
  configPaths,
  prepareConfigs,
  readConfigState,
  syncConfigState,
  usesLocalConfig,
  writeConfigState,
} from "../lib/config.mjs";

const tempDirs = [];
function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "runs-config-"));
  tempDirs.push(root);
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function writeTemplates(root) {
  const paths = configPaths(root);
  fs.mkdirSync(path.dirname(paths.dashboardTemplate), { recursive: true });
  fs.mkdirSync(path.dirname(paths.ingestTemplate), { recursive: true });
  fs.writeFileSync(
    paths.dashboardTemplate,
    `{
  "routes": [{ "pattern": "runs.example.com", "custom_domain": true }],
  "vars": {
    "ACCESS_TEAM_DOMAIN": "",
    "ACCESS_AUD": "",
    "DEFAULT_SHOE_TARGET_KM": "700"
  },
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
}

void test("checkouts without template configs keep their old behavior", () => {
  const root = tempRoot();
  assert.equal(usesLocalConfig(root), false);
  assert.equal(prepareConfigs(root), null);
  assert.equal(readConfigState(root).databaseId, undefined);
});

void test("standalone templates render ignored configs and persist non-secret choices", () => {
  const root = tempRoot();
  writeTemplates(root);

  const initial = prepareConfigs(root);
  assert.equal(usesLocalConfig(root), true);
  assert.match(initial.dashboard, /"pattern": "runs\.example\.com"/);
  assert.match(initial.dashboard, /"ACCESS_TEAM_DOMAIN": ""/);
  assert.match(initial.ingest, /DISPLAY_TZ = "UTC"/);
  assert.equal(fs.existsSync(configPaths(root).dashboard), true);
  assert.equal(fs.existsSync(configPaths(root).ingest), true);
  assert.equal(readConfigState(root).timezone, "UTC");
  assert.equal(readConfigState(root).shoeTargetKm, "700");

  // Simulate setup/access patching the generated files, then syncing local
  // state. The tracked templates stay untouched.
  const templateBefore = fs.readFileSync(configPaths(root).dashboardTemplate, "utf8");
  fs.writeFileSync(
    configPaths(root).dashboard,
    initial.dashboard
      .replace('"pattern": "runs.example.com"', '"pattern": "runs.mine.test"')
      .replace('"ACCESS_TEAM_DOMAIN": ""', '"ACCESS_TEAM_DOMAIN": "team.cloudflareaccess.com"')
      .replace('"ACCESS_AUD": ""', '"ACCESS_AUD": "abc123"')
      .replace('"DEFAULT_SHOE_TARGET_KM": "700"', '"DEFAULT_SHOE_TARGET_KM": "650"')
      .replace('"database_id": ""', '"database_id": "db-123"'),
  );
  fs.writeFileSync(
    configPaths(root).ingest,
    initial.ingest
      .replace('DISPLAY_TZ = "UTC"', 'DISPLAY_TZ = "America/New_York"')
      .replace('database_id = ""', 'database_id = "db-123"'),
  );
  syncConfigState(root);
  const state = readConfigState(root);
  assert.equal(state.domain, "runs.mine.test");
  assert.equal(state.databaseId, "db-123");
  assert.equal(state.accessTeam, "team.cloudflareaccess.com");
  assert.equal(state.accessAud, "abc123");
  assert.equal(state.shoeTargetKm, "650");
  assert.equal(state.timezone, "America/New_York");
  assert.equal(fs.readFileSync(configPaths(root).dashboardTemplate, "utf8"), templateBefore);

  // Re-rendering after a code update starts from the template defaults but
  // preserves every local choice.
  const rendered = prepareConfigs(root);
  assert.match(rendered.dashboard, /"pattern": "runs\.mine\.test"/);
  assert.match(rendered.dashboard, /"ACCESS_AUD": "abc123"/);
  assert.match(rendered.dashboard, /"DEFAULT_SHOE_TARGET_KM": "650"/);
  assert.match(rendered.dashboard, /"database_id": "db-123"/);
  assert.match(rendered.ingest, /DISPLAY_TZ = "America\/New_York"/);
  assert.equal(fs.existsSync(configPaths(root).state), true);
  assert.equal(fs.statSync(configPaths(root).state).mode & 0o777, 0o600);
});

void test("manual edits to rendered configs win over saved state", () => {
  const root = tempRoot();
  writeTemplates(root);
  prepareConfigs(root, { timezone: "UTC" });
  assert.equal(readConfigState(root).timezone, "UTC");

  // Changing the rendered file is the documented way to adjust local config;
  // the next render must keep it instead of reverting to saved state.
  assert.equal(prepareConfigs(root, { shoeTargetKm: "800" }).state.shoeTargetKm, "800");
  assert.match(prepareConfigs(root).dashboard, /"DEFAULT_SHOE_TARGET_KM": "800"/);

  fs.writeFileSync(
    configPaths(root).ingest,
    fs
      .readFileSync(configPaths(root).ingest, "utf8")
      .replace('DISPLAY_TZ = "UTC"', 'DISPLAY_TZ = "Asia/Tokyo"'),
  );
  let rendered = prepareConfigs(root);
  assert.match(rendered.ingest, /DISPLAY_TZ = "Asia\/Tokyo"/);
  assert.equal(readConfigState(root).timezone, "Asia/Tokyo");

  // A later manual edit keeps winning over the saved state too.
  fs.writeFileSync(
    configPaths(root).ingest,
    fs
      .readFileSync(configPaths(root).ingest, "utf8")
      .replace('DISPLAY_TZ = "Asia/Tokyo"', 'DISPLAY_TZ = "America/New_York"'),
  );
  rendered = prepareConfigs(root);
  assert.match(rendered.ingest, /DISPLAY_TZ = "America\/New_York"/);
  assert.equal(readConfigState(root).timezone, "America/New_York");
});

void test("re-rendering adopts changed template defaults when no local value exists", () => {
  const root = tempRoot();
  writeTemplates(root);
  prepareConfigs(root);
  const state = readConfigState(root);
  delete state.timezone;
  state.timezone = "";
  writeConfigState(root, state);
  // Write actual configs with blank timezone to simulate an unset local choice.
  fs.writeFileSync(
    configPaths(root).ingest,
    fs
      .readFileSync(configPaths(root).ingest, "utf8")
      .replace('DISPLAY_TZ = "UTC"', 'DISPLAY_TZ = ""'),
  );
  syncConfigState(root);
  fs.writeFileSync(
    configPaths(root).ingestTemplate,
    fs
      .readFileSync(configPaths(root).ingestTemplate, "utf8")
      .replace('DISPLAY_TZ = "UTC"', 'DISPLAY_TZ = "Asia/Tokyo"'),
  );
  // Clear saved value and actual value to prove fallback to the template.
  writeConfigState(root, { ...readConfigState(root), timezone: "" });
  fs.writeFileSync(
    configPaths(root).ingest,
    fs
      .readFileSync(configPaths(root).ingest, "utf8")
      .replace('DISPLAY_TZ = "UTC"', 'DISPLAY_TZ = ""'),
  );
  const rendered = prepareConfigs(root);
  assert.match(rendered.ingest, /DISPLAY_TZ = "Asia\/Tokyo"/);
});
