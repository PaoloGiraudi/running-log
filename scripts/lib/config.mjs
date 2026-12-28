// Local deployment configuration for standalone Running Log clones.
//
// Tracked `*.template` files contain neutral defaults. Setup renders the real
// Wrangler configs as gitignored files from those templates. The rendered
// files are the local source of truth; `.runs-tracker/config.json` mirrors
// their non-secret choices as a fallback for when a rendered file is missing.
// Ordinary code updates can therefore fast-forward without conflicting with
// a user's deployment values.
//
// Older checkouts without template files get `null` from these helpers and
// keep their historical in-place config behavior.

import fs from "node:fs";
import path from "node:path";

export const STATE_FILE = ".runs-tracker/config.json";

export function configPaths(root) {
  const dashboardDir = path.join(root, "apps", "runs-dashboard");
  const ingestDir = path.join(root, "apps", "fitotrack-ingest");
  return {
    dashboard: path.join(dashboardDir, "wrangler.jsonc"),
    dashboardTemplate: path.join(dashboardDir, "wrangler.template.jsonc"),
    ingest: path.join(ingestDir, "wrangler.toml"),
    ingestTemplate: path.join(ingestDir, "wrangler.template.toml"),
    state: path.join(root, STATE_FILE),
  };
}

export function usesLocalConfig(root) {
  const paths = configPaths(root);
  return fs.existsSync(paths.dashboardTemplate) && fs.existsSync(paths.ingestTemplate);
}

export function readConfigState(root) {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPaths(root).state, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function cleanState(state) {
  const clean = {};
  for (const key of [
    "databaseId",
    "databaseName",
    "domain",
    "accessTeam",
    "accessAud",
    "timezone",
    "shoeTargetKm",
  ]) {
    if (state[key] != null) clean[key] = String(state[key]);
  }
  return clean;
}

export function writeConfigState(root, state) {
  const file = configPaths(root).state;
  const clean = cleanState(state);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(clean, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // best effort (Windows)
  }
  return clean;
}

function replaceValue(text, pattern, value) {
  return text.replace(pattern, (match, prefix, suffix) => `${prefix}${value}${suffix}`);
}

function readActual(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function parsedValue(text, pattern) {
  const match = pattern.exec(text);
  return match ? match[1] : null;
}

function parseDashboard(text) {
  return {
    domain: parsedValue(text, /"pattern":\s*"([^"]*)"/),
    accessTeam: parsedValue(text, /"ACCESS_TEAM_DOMAIN":\s*"([^"]*)"/),
    accessAud: parsedValue(text, /"ACCESS_AUD":\s*"([^"]*)"/),
    shoeTargetKm: parsedValue(text, /"DEFAULT_SHOE_TARGET_KM":\s*"([^"]*)"/),
    databaseId: parsedValue(text, /"database_id":\s*"([^"]*)"/),
    databaseName: parsedValue(text, /"database_name":\s*"([^"]*)"/),
  };
}

function parseIngest(text) {
  return {
    timezone: parsedValue(text, /DISPLAY_TZ\s*=\s*"([^"]*)"/),
    databaseId: parsedValue(text, /database_id\s*=\s*"([^"]*)"/),
    databaseName: parsedValue(text, /database_name\s*=\s*"([^"]*)"/),
  };
}

/**
 * Pick a value from rendered configs. A key that is present (even blank)
 * wins over saved state; a missing key (null) falls through.
 */
function firstActualValue(...values) {
  const found = values.filter((value) => value !== null && value !== undefined);
  if (found.length === 0) return null;
  return found.find((value) => value !== "") ?? "";
}

export function syncConfigState(root) {
  if (!usesLocalConfig(root)) return null;
  const paths = configPaths(root);
  const previous = readConfigState(root);
  const dashboard = parseDashboard(readActual(paths.dashboard));
  const ingest = parseIngest(readActual(paths.ingest));
  return writeConfigState(root, {
    ...previous,
    // The rendered Wrangler files are the local source of truth when a key
    // is present there (including a deliberate blank). Saved state only
    // fills gaps for keys missing from the rendered files.
    databaseId:
      firstActualValue(dashboard.databaseId, ingest.databaseId) ?? previous.databaseId ?? "",
    databaseName:
      firstActualValue(dashboard.databaseName, ingest.databaseName) ??
      previous.databaseName ??
      "runs",
    domain: dashboard.domain ?? previous.domain ?? "runs.example.com",
    accessTeam: dashboard.accessTeam ?? previous.accessTeam ?? "",
    accessAud: dashboard.accessAud ?? previous.accessAud ?? "",
    shoeTargetKm: dashboard.shoeTargetKm ?? previous.shoeTargetKm ?? "700",
    timezone: ingest.timezone ?? previous.timezone ?? "UTC",
  });
}

/**
 * Render both Wrangler configs from the tracked templates.
 *
 * Precedence per key: explicit overrides, then the existing rendered config
 * (the local source of truth, including deliberate blanks), then saved state
 * in `.runs-tracker/config.json`, then the tracked template default. This
 * lets calling setup after an update refresh config defaults without
 * reverting manual edits or losing deployment identifiers when a rendered
 * file is missing.
 *
 * With `{ write: false }` nothing is written; callers get the rendered text
 * and resolved state in memory (used by dry runs).
 */
export function prepareConfigs(root, overrides = {}, { write = true } = {}) {
  if (!usesLocalConfig(root)) return null;
  const paths = configPaths(root);
  const previousState = readConfigState(root);

  const actualDashboardText = readActual(paths.dashboard);
  const actualIngestText = readActual(paths.ingest);
  const oldDashboard = parseDashboard(actualDashboardText);
  const oldIngest = parseIngest(actualIngestText);

  const dashboardTemplate = fs.readFileSync(paths.dashboardTemplate, "utf8");
  const ingestTemplate = fs.readFileSync(paths.ingestTemplate, "utf8");
  const dashboardDefaults = parseDashboard(dashboardTemplate);
  const ingestDefaults = parseIngest(ingestTemplate);

  function resolveValue(actualValue, key, fallback) {
    const value =
      overrides[key] !== undefined
        ? overrides[key]
        : actualValue !== null && actualValue !== undefined
          ? actualValue
          : previousState[key];
    return value == null || value === "" ? (fallback ?? "") : value;
  }

  const domain = resolveValue(oldDashboard.domain, "domain", dashboardDefaults.domain);
  const accessTeam = resolveValue(
    oldDashboard.accessTeam,
    "accessTeam",
    dashboardDefaults.accessTeam,
  );
  const accessAud = resolveValue(oldDashboard.accessAud, "accessAud", dashboardDefaults.accessAud);
  const shoeTargetKm = resolveValue(
    oldDashboard.shoeTargetKm,
    "shoeTargetKm",
    dashboardDefaults.shoeTargetKm || "700",
  );
  const databaseId = resolveValue(
    firstActualValue(oldDashboard.databaseId, oldIngest.databaseId),
    "databaseId",
    dashboardDefaults.databaseId,
  );
  const databaseName = resolveValue(
    firstActualValue(oldDashboard.databaseName, oldIngest.databaseName),
    "databaseName",
    dashboardDefaults.databaseName || ingestDefaults.databaseName,
  );
  const timezone = resolveValue(oldIngest.timezone, "timezone", ingestDefaults.timezone || "UTC");

  let dashboard = dashboardTemplate;
  dashboard = replaceValue(dashboard, /("pattern":\s*")[^"]*(")/, domain);
  dashboard = replaceValue(dashboard, /("ACCESS_TEAM_DOMAIN":\s*")[^"]*(")/, accessTeam);
  dashboard = replaceValue(dashboard, /("ACCESS_AUD":\s*")[^"]*(")/, accessAud);
  dashboard = replaceValue(dashboard, /("DEFAULT_SHOE_TARGET_KM":\s*")[^"]*(")/, shoeTargetKm);
  dashboard = replaceValue(dashboard, /("database_id":\s*")[^"]*(")/, databaseId);
  dashboard = replaceValue(dashboard, /("database_name":\s*")[^"]*(")/, databaseName);

  let ingest = ingestTemplate;
  const renderToml = (text, key, value) =>
    text.replace(
      new RegExp(`^(${key}\\s*=\\s*")[^"]*(")$`, "m"),
      (_match, before, after) => `${before}${value}${after}`,
    );
  ingest = renderToml(ingest, "DISPLAY_TZ", timezone);
  ingest = renderToml(ingest, "database_name", databaseName);
  ingest = renderToml(ingest, "database_id", databaseId);

  const nextState = cleanState({
    databaseId,
    databaseName,
    domain,
    accessTeam,
    accessAud,
    timezone,
    shoeTargetKm,
  });

  if (write) {
    // Plain local files, not secrets themselves: worker identifiers are public.
    // The sensitive ENDPOINT_TOKEN remains only in the mode-0600 .dev.vars.
    if (actualDashboardText !== dashboard) fs.writeFileSync(paths.dashboard, dashboard);
    if (actualIngestText !== ingest) fs.writeFileSync(paths.ingest, ingest);
    writeConfigState(root, nextState);
  }

  return {
    dashboard,
    ingest,
    state: write ? readConfigState(root) : nextState,
  };
}
