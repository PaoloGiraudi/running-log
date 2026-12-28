// Read-only plan for setup/create. Nothing in this module writes files or
// calls a mutating Cloudflare/wrangler/Terraform command. It renders preview
// configs in memory, inspects local files, and optionally performs read-only
// discovery (wrangler whoami / d1 list, GET-only Cloudflare API calls).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { bold, cyan, dim, green, red, yellow } from "./ansi.mjs";
import { configPaths, prepareConfigs, readConfigState, usesLocalConfig } from "./config.mjs";

const API = "https://api.cloudflare.com/client/v4";

export function defaultRun(command, args, { cwd } = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function parseDashboard(text) {
  return {
    domain: /"pattern":\s*"([^"]+)"/.exec(text)?.[1] ?? "",
    databaseName: /"database_name":\s*"([^"]+)"/.exec(text)?.[1] ?? "",
    shoeTargetKm: /"DEFAULT_SHOE_TARGET_KM":\s*"([^"]*)"/.exec(text)?.[1] ?? "",
  };
}

function parseIngest(text) {
  return {
    timezone: /^\s*DISPLAY_TZ\s*=\s*"([^"]*)"/m.exec(text)?.[1] ?? "",
    databaseName: /^\s*database_name\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? "",
  };
}

function migrationFiles(root) {
  try {
    return fs
      .readdirSync(path.join(root, "migrations", "runs"))
      .filter((name) => name.endsWith(".sql"))
      .sort();
  } catch {
    return [];
  }
}

function normalizeEmails(emails) {
  const list = Array.isArray(emails) ? emails : String(emails ?? "").split(",");
  return list.map((email) => email.trim()).filter(Boolean);
}

function normalizeTeam(team) {
  const value = String(team ?? "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.cloudflareaccess\.com$/, "");
  return value ? `${value}.cloudflareaccess.com` : "";
}

async function apiGet(fetchImpl, token, endpoint) {
  if (!token || !fetchImpl) return { ok: false, reason: "no Cloudflare API token" };
  try {
    const res = await fetchImpl(`${API}${endpoint}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      const detail = (json?.errors ?? []).map((error) => error.message).join("; ");
      return {
        ok: false,
        status: res.status,
        reason: detail || `HTTP ${res.status}`,
      };
    }
    return { ok: true, data: json.result };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

function plannedApps(domain, emails) {
  const appName = "runs-dashboard";
  return [
    {
      key: "dashboard",
      name: appName,
      domain,
      action: "planned",
      policy: `allow ${emails.join(", ")}`,
    },
    {
      key: "manifest",
      name: `${appName} install manifest.webmanifest`,
      domain: `${domain}/manifest.webmanifest`,
      action: "planned",
      policy: "bypass everyone",
    },
    {
      key: "icons",
      name: `${appName} install icons/*`,
      domain: `${domain}/icons/*`,
      action: "planned",
      policy: "bypass everyone",
    },
  ];
}

async function inspectAccess({ token, account, domain, emails, team, fetchImpl }) {
  let teamDomain = normalizeTeam(team);
  const warnings = [];
  const blockers = [];

  if (!teamDomain && token && account) {
    const org = await apiGet(fetchImpl, token, `/accounts/${account}/access/organizations`);
    if (org.ok && org.data?.auth_domain) teamDomain = org.data.auth_domain;
    else
      warnings.push("Could not read the Zero Trust team domain; pass `--team <name>` if needed.");
  }

  const idp = { name: "One-time PIN", type: "onetimepin", action: "planned" };
  const apps = plannedApps(domain, emails);
  let verified = false;

  if (token && account) {
    const idps = await apiGet(fetchImpl, token, `/accounts/${account}/access/identity_providers`);
    if (idps.ok) {
      const existing = (idps.data ?? []).find((item) => item.type === "onetimepin");
      idp.action = existing ? "reuse" : "create";
      verified = true;
    } else {
      warnings.push(`Could not read Access identity providers: ${idps.reason}`);
    }

    const existingApps = await apiGet(fetchImpl, token, `/accounts/${account}/access/apps`);
    if (existingApps.ok) {
      const existingList = existingApps.data ?? [];
      for (const app of apps) {
        const existing = existingList.find((item) => item.domain === app.domain);
        app.action = existing ? "reuse" : "create";
        if (!existing) continue;
        app.id = existing.id;
        if (app.key === "dashboard") {
          const policies = await apiGet(
            fetchImpl,
            token,
            `/accounts/${account}/access/apps/${existing.id}/policies`,
          );
          if (policies.ok) {
            app.policyAction = (policies.data ?? []).some((item) => item.decision === "allow")
              ? "reuse"
              : "create";
          }
        }
      }
      verified = true;
    } else {
      warnings.push(`Could not read Access applications: ${existingApps.reason}`);
    }
  }

  if (!token) blockers.push("CLOUDFLARE_API_TOKEN is not set: Access cannot be provisioned.");
  if (token && account && !teamDomain) {
    blockers.push("Zero Trust team name is unknown: pass `--team <name>`.");
  }

  return {
    teamDomain,
    idp,
    apps,
    verified,
    warnings,
    blockers,
  };
}

/**
 * Build a read-only setup plan. `run` and `fetchImpl` are injectable so tests
 * exercise every branch without a Cloudflare account or network.
 */
export async function createPlan({
  root,
  localOnly = false,
  domain = "",
  emails = [],
  team = "",
  account = "",
  timezone = "",
  shoeTargetKm = "",
  dbName = "",
  force = false,
  planOnly = true,
  deploy = planOnly ? "skip" : "ask",
  run = defaultRun,
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  const paths = configPaths(root);
  const templates = usesLocalConfig(root);
  // write:false: render in memory only, so a dry run does not create rendered
  // Wrangler configs or .runs-tracker state either.
  const prepared = prepareConfigs(root, {}, { write: false });
  const dashboardText = prepared?.dashboard ?? readText(paths.dashboard);
  const ingestText = prepared?.ingest ?? readText(paths.ingest);
  const state = prepared?.state ?? readConfigState(root);
  const dash = parseDashboard(dashboardText);
  const ing = parseIngest(ingestText);

  const plannedDomain = String(domain || dash.domain || "runs.example.com").trim();
  const plannedEmails = normalizeEmails(emails);
  const plannedDbName = String(dbName || ing.databaseName || dash.databaseName || "runs").trim();
  const plannedTz = String(timezone || ing.timezone || state.timezone || "UTC").trim();
  const plannedShoeTargetKm = String(
    shoeTargetKm || dash.shoeTargetKm || state.shoeTargetKm || "700",
  ).trim();
  const migrations = migrationFiles(root);

  const ingestVars = path.join(root, "apps", "fitotrack-ingest", ".dev.vars");
  const dashboardVars = path.join(root, "apps", "runs-dashboard", ".dev.vars");
  const ingestVarsText = readText(ingestVars);
  const hasEndpointToken = /^\s*ENDPOINT_TOKEN\s*=\S+/m.test(ingestVarsText);
  const hasDashboardVars = fs.existsSync(dashboardVars);

  const local = {
    templates,
    files: [
      templates
        ? "render apps/runs-dashboard/wrangler.jsonc"
        : "update apps/runs-dashboard/wrangler.jsonc",
      templates
        ? "render apps/fitotrack-ingest/wrangler.toml"
        : "update apps/fitotrack-ingest/wrangler.toml",
      ...(templates ? ["save .runs-tracker/config.json"] : []),
    ],
    database: `local D1 "${plannedDbName}": create or reuse`,
    migrations: `apply ${migrations.length} local migration${migrations.length === 1 ? "" : "s"}${migrations.length ? ` (${migrations.join(", ")})` : ""}`,
    token:
      hasEndpointToken && !force
        ? "keep ENDPOINT_TOKEN"
        : hasEndpointToken
          ? "regenerate ENDPOINT_TOKEN (--force)"
          : "generate ENDPOINT_TOKEN",
    tokenFile: "apps/fitotrack-ingest/.dev.vars",
    dashboardVars: hasDashboardVars ? "keep dev login overrides" : "write dev login overrides",
    dashboardVarsFile: "apps/runs-dashboard/.dev.vars",
  };

  const blockers = [];
  const warnings = [];
  let session = null;
  let zone = null;
  let database = null;
  let access = null;
  let workers = null;
  let deployPlan = null;

  if (localOnly) {
    deployPlan = "not applicable in local mode";
  } else {
    const token = env.CLOUDFLARE_API_TOKEN ?? "";
    const who = run("pnpm", ["exec", "wrangler", "whoami"], { cwd: root });
    const whoOut = who.stdout ?? "";
    const accountId =
      String(account || "").trim() ||
      env.CLOUDFLARE_ACCOUNT_ID ||
      /[0-9a-f]{32}/i.exec(whoOut)?.[0] ||
      "";
    const whoEmail = /email:\s*(\S+)/i.exec(whoOut)?.[1] ?? "";
    const terraformOk = run("terraform", ["version"], { cwd: root }).ok;

    session = {
      loggedIn: Boolean(who.ok),
      accountId,
      email: whoEmail,
      token: Boolean(token),
      terraform: terraformOk,
    };

    if (!session.loggedIn) {
      blockers.push(
        "Cloudflare login not detected: run `pnpm exec wrangler login` before the real setup.",
      );
    } else if (!accountId) {
      blockers.push("Cloudflare account id not detected: pass `--account <id>` or log in again.");
    }

    if (plannedEmails.length > 0) {
      if (!session.token) {
        blockers.push("CLOUDFLARE_API_TOKEN is not set: Access cannot be provisioned.");
      }
      if (!session.terraform) {
        blockers.push(
          "Terraform is not installed: Access provisioning needs Terraform 1.x (or use `pnpm run access:setup` with a token).",
        );
      }
      access = await inspectAccess({
        token,
        account: accountId,
        domain: plannedDomain,
        emails: plannedEmails,
        team,
        fetchImpl,
      });
      blockers.push(...access.blockers);
      warnings.push(...access.warnings);

      if (token && plannedDomain) {
        const zones = await apiGet(fetchImpl, token, "/zones?per_page=50");
        if (!zones.ok) {
          zone = { status: "unverified", name: "", reason: zones.reason };
          warnings.push(`Could not validate the zone for ${plannedDomain}: ${zones.reason}`);
        } else {
          const list = Array.isArray(zones.data) ? zones.data : [];
          const match = list
            .filter(
              (candidate) =>
                plannedDomain === candidate.name || plannedDomain.endsWith(`.${candidate.name}`),
            )
            .sort((a, b) => String(b.name).length - String(a.name).length)[0];
          if (match) {
            zone = { status: "ok", name: match.name, id: match.id ?? "" };
          } else {
            zone = {
              status: "missing",
              name: "",
              reason: "domain is not in a zone on this account",
            };
            blockers.push(
              `Domain ${plannedDomain} does not match a zone on this Cloudflare account.`,
            );
          }
        }
      } else {
        zone = {
          status: "unverified",
          name: "",
          reason: session.token ? "domain unavailable" : "CLOUDFLARE_API_TOKEN not set",
        };
        warnings.push(`Zone not validated for ${plannedDomain}: ${zone.reason}.`);
      }
    } else {
      warnings.push("No --emails given: Cloudflare Access will not be provisioned by setup.");
      if (!session.token) warnings.push("CLOUDFLARE_API_TOKEN is not set.");
      if (!session.terraform) warnings.push("Terraform is not installed.");
      zone = {
        status: "unverified",
        name: "",
        reason: session.token ? "Access setup skipped" : "CLOUDFLARE_API_TOKEN not set",
      };
    }

    if (session.loggedIn) {
      const list = run("pnpm", ["exec", "wrangler", "d1", "list", "--json"], { cwd: root });
      let dbList = null;
      if (list.ok) {
        try {
          dbList = JSON.parse(list.stdout);
        } catch {
          dbList = null;
        }
      }
      if (Array.isArray(dbList)) {
        const existing = dbList.find((item) => item.name === plannedDbName);
        database = existing
          ? { action: "reuse", name: plannedDbName, id: existing.uuid ?? existing.id ?? "" }
          : { action: "create", name: plannedDbName, id: "" };
      } else {
        database = { action: "create-or-reuse", name: plannedDbName, id: "" };
        warnings.push("Could not read the D1 database list; plan assumes create if missing.");
      }
    } else {
      database = { action: "create-or-reuse-once-logged-in", name: plannedDbName, id: "" };
    }

    workers = [
      {
        name: "fitotrack-ingest",
        note: "ingest Worker + ENDPOINT_TOKEN secret",
        action: "deploy later",
      },
      {
        name: "runs-dashboard",
        note: `app Worker + ${plannedDomain}`,
        action: "deploy later",
      },
    ];
    deployPlan =
      planOnly || deploy === "skip"
        ? "skipped - run `pnpm run deploy:runs` later when ready"
        : deploy === "auto"
          ? "deploy both Workers automatically after provisioning (--yes)"
          : "ask after provisioning whether to publish both Workers";
  }

  return {
    planOnly,
    localOnly,
    root,
    choices: {
      domain: plannedDomain,
      emails: plannedEmails,
      dbName: plannedDbName,
      timezone: plannedTz,
      shoeTargetKm: plannedShoeTargetKm,
      force: Boolean(force),
    },
    local,
    cloud: localOnly
      ? null
      : {
          session,
          zone,
          database,
          migrations: `apply ${migrations.length} migration${migrations.length === 1 ? "" : "s"} to remote D1`,
          access,
          workers,
          deploy: deployPlan,
        },
    deploy: deployPlan,
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
  };
}

function actionLabel(action) {
  if (action === "reuse") return "reuse existing";
  if (action === "create") return "create";
  if (action === "planned") return "planned (state not checked)";
  if (action === "create-or-reuse") return "create if missing (verification skipped)";
  if (action === "create-or-reuse-once-logged-in") return "create if missing (after login)";
  return String(action).replaceAll("-", " ");
}

function checkLine(ok, text) {
  return ok ? `${green("✔")} ${text}` : `${yellow("!")} ${text}`;
}

/** Render the plan for terminals (same plain text on CI logs, colors on TTY). */
export function renderPlan(plan) {
  const lines = [];
  const title = plan.planOnly ? "Plan (dry run) - no changes" : "Plan - review before changes";
  lines.push(bold(title));
  lines.push("");

  lines.push(cyan(bold("App")));
  lines.push(`  url          ${bold(plan.choices.domain)}`);
  lines.push(
    `  access       ${plan.choices.emails.length ? bold(plan.choices.emails.join(", ")) : dim("none (Access skipped)")}`,
  );
  lines.push(`  timezone     ${bold(plan.choices.timezone)}`);
  lines.push(`  shoe target  ${bold(plan.choices.shoeTargetKm)} km`);
  lines.push(`  database     ${bold(plan.choices.dbName)}`);
  lines.push("");

  lines.push(cyan(bold("Local")));
  for (const item of plan.local.files) lines.push(`  ${dim("·")} ${item}`);
  lines.push(`  ${dim("·")} ${plan.local.database}`);
  lines.push(`  ${dim("·")} ${plan.local.migrations}`);
  lines.push(`  ${dim("·")} ${plan.local.token} in ${plan.local.tokenFile}`);
  lines.push(`  ${dim("·")} ${plan.local.dashboardVars} in ${plan.local.dashboardVarsFile}`);
  lines.push("");

  if (plan.cloud) {
    const { session, zone, database, migrations, access, workers, deploy } = plan.cloud;
    lines.push(cyan(bold("Cloudflare")));
    const accountLabel = session.accountId
      ? `${session.accountId}${session.email ? ` (${session.email})` : ""}`
      : "not detected";
    lines.push(`  account      ${session.accountId ? bold(accountLabel) : yellow(accountLabel)}`);
    lines.push(
      `  login        ${checkLine(session.loggedIn, session.loggedIn ? "wrangler logged in" : "wrangler login not detected")}`,
    );
    lines.push(
      `  api token    ${checkLine(session.token, session.token ? "CLOUDFLARE_API_TOKEN is set" : "CLOUDFLARE_API_TOKEN is not set")}`,
    );
    lines.push(
      `  terraform    ${checkLine(session.terraform, session.terraform ? "Terraform is installed" : "Terraform is not installed")}`,
    );
    if (zone) {
      const zoneText =
        zone.status === "ok"
          ? `${zone.name} (zone validated)`
          : zone.status === "missing"
            ? `no matching zone (${zone.reason})`
            : `unverified (${zone.reason})`;
      lines.push(`  zone         ${zone.status === "ok" ? zoneText : yellow(zoneText)}`);
    }
    lines.push(
      `  D1           ${bold(database.name)} - ${actionLabel(database.action)}${database.id ? dim(` (${database.id})`) : ""}`,
    );
    lines.push(`  migrations   ${migrations}`);
    if (access) {
      lines.push("  Access");
      lines.push(`    identity   One-time PIN - ${actionLabel(access.idp.action)}`);
      if (access.teamDomain) lines.push(`    team       ${access.teamDomain}`);
      for (const app of access.apps) {
        const role = app.key === "dashboard" ? "app" : app.key;
        const policy =
          app.key === "dashboard"
            ? ` [allow policy: ${app.policyAction ? actionLabel(app.policyAction) : `planned (${app.policy})`}]`
            : " [bypass]";
        lines.push(`    ${role.padEnd(10)} ${app.domain} - ${actionLabel(app.action)}${policy}`);
      }
    } else {
      lines.push(`  Access       ${dim("skipped (no --emails)")}`);
    }
    lines.push("  Workers");
    for (const worker of workers) {
      lines.push(`    ${worker.name.padEnd(16)} ${worker.note} - ${worker.action}`);
    }
    lines.push(`  deployment   ${deploy}`);
    lines.push("");
  } else {
    lines.push(cyan(bold("Cloudflare")));
    lines.push(`  ${dim("skipped (--local-only) - no Cloudflare API calls or resources")}`);
    lines.push("");
  }

  if (plan.blockers.length || plan.warnings.length) {
    lines.push(cyan(bold("Checks")));
    for (const blocker of plan.blockers) lines.push(`  ${red("✖")} ${blocker}`);
    for (const warning of plan.warnings) lines.push(`  ${yellow("!")} ${warning}`);
    lines.push("");
  } else {
    lines.push(`${green("✔")} Checks passed.`);
    lines.push("");
  }

  lines.push(
    plan.planOnly
      ? dim("No changes made. Run again without --dry-run to apply.")
      : dim("Nothing changed yet. Confirm to apply."),
  );
  return lines.join("\n");
}
