#!/usr/bin/env node
// Create (or reuse) the Cloudflare Access application and allow policy for the
// dashboard, then write the team domain + AUD into wrangler.jsonc.
//
//   CLOUDFLARE_API_TOKEN=... pnpm run access:setup -- --emails me@example.com
//
// Flags:
//   --domain <host>     dashboard hostname (default: read from wrangler.jsonc)
//   --emails <list>     comma-separated allow list (required on first run)
//   --team <name>       Zero Trust team name; default: read from the API
//   --account <id>      account id; default: env or `wrangler whoami`
//   --session <dur>     Access session duration (default 24h)
//   --dry-run           print what would change, touch nothing
//
// Token permissions (Account scoped, this account):
//   - Access: Apps and Policies            -> Edit
//   - Access: Organizations, Identity Providers, and Groups -> Edit
//
// What it does NOT do: create the Zero Trust organization (that needs a
// payment method and is a one-time dashboard step) or deploy the Worker.
// It is idempotent: an existing app on the same domain is reused rather than
// duplicated. Explicit --emails replace the include list of a single existing
// allow policy; ambiguous policy sets require manual reconciliation.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { prepareConfigs, syncConfigState, usesLocalConfig } from "./lib/config.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONFIG = path.join(ROOT, "apps", "runs-dashboard", "wrangler.jsonc");
const API = "https://api.cloudflare.com/client/v4";

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const value = (f, fallback) => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const dryRun = has("--dry-run");
const session = value("--session", "24h");
const emails = value("--emails", "")
  .split(",")
  .map((e) => e.trim())
  .filter(Boolean);
const explicitTeam = value("--team", "");
const token = process.env.CLOUDFLARE_API_TOKEN ?? "";

const log = (m) => console.log(`· ${m}`);
const die = (m) => {
  console.error(`! ${m}`);
  process.exit(1);
};

if (has("--emails") && emails.length === 0) {
  die(
    "--emails was given but contains no email addresses; refusing to leave authorization unchanged",
  );
}

// Compute the local Wrangler config in memory so a fresh standalone clone
// works. Writes wait until the API changes succeed, and dry runs write nothing.
const prepared = prepareConfigs(ROOT, {}, { write: false });
const configText = prepared?.dashboard ?? fs.readFileSync(CONFIG, "utf8");
const domain =
  value("--domain", "") ||
  /"routes":\s*\[\{\s*"pattern":\s*"([^"]+)"/.exec(configText)?.[1] ||
  die("could not determine the domain: pass --domain");

if (!token) {
  die(
    "CLOUDFLARE_API_TOKEN is not set. Create a token with\n" +
      "  Access: Apps and Policies -> Edit\n" +
      "  Access: Organizations, Identity Providers, and Groups -> Edit\n" +
      "then: CLOUDFLARE_API_TOKEN=... pnpm run access:setup -- --emails you@example.com",
  );
}

async function api(method, endpoint, body) {
  const init = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(`${API}${endpoint}`, init);
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const messages = (json?.errors ?? []).map((e) => e.message).join("; ");
    die(`${method} ${endpoint} -> ${res.status} ${messages || res.statusText}`);
  }
  return json.result;
}

function accountId() {
  const explicit = value("--account", "") || process.env.CLOUDFLARE_ACCOUNT_ID;
  if (explicit) return explicit;
  const who = spawnSync("pnpm", ["exec", "wrangler", "whoami"], { encoding: "utf8" });
  const match = /[0-9a-f]{32}/i.exec(who.stdout ?? "");
  if (!match) die("could not determine the account id: pass --account");
  return match[0];
}

const account = accountId();

// --- team domain -----------------------------------------------------------

let team = explicitTeam
  .trim()
  .replace(/^https?:\/\//, "")
  .replace(/\/.*$/, "");
if (!team) {
  try {
    const org = await api("GET", `/accounts/${account}/access/organizations`);
    team = org?.auth_domain ?? "";
  } catch {
    // The token may lack the Organizations permission; the app still works,
    // but the JWT verification needs the domain.
  }
}
if (!team) die("could not read the Zero Trust team domain: add it with --team <name>");
if (!team.endsWith(".cloudflareaccess.com")) team = `${team}.cloudflareaccess.com`;
log(`team domain: ${team}`);

// --- one-time PIN identity provider ---------------------------------------
// Optional: if the org already has an IdP, Access uses it. A dedicated OTP
// IdP plus auto_redirect means one screen: enter email, get a code.

let otpId = null;
try {
  const idps = await api("GET", `/accounts/${account}/access/identity_providers`);
  const existing = (idps ?? []).find((i) => i.type === "onetimepin");
  if (existing) {
    otpId = existing.id;
    log("one-time PIN identity provider: already configured");
  } else if (!dryRun) {
    const created = await api("POST", `/accounts/${account}/access/identity_providers`, {
      name: "One-time PIN",
      type: "onetimepin",
      config: {},
    });
    otpId = created?.id ?? null;
    log("one-time PIN identity provider: created");
  }
} catch {
  log("one-time PIN identity provider: skipped (token lacks the permission)");
}

// --- application -----------------------------------------------------------

const apps = await api("GET", `/accounts/${account}/access/apps`);
let app = (apps ?? []).find((a) => a.domain === domain);

if (!app) {
  if (dryRun) {
    log(`would create Access application for ${domain}`);
    process.exit(0);
  }
  app = await api("POST", `/accounts/${account}/access/apps`, {
    name: "runs-dashboard",
    domain,
    type: "self_hosted",
    session_duration: session,
    ...(otpId ? { allowed_idps: [otpId], auto_redirect_to_identity: true } : {}),
  });
  log(`created Access application for ${domain}`);
} else {
  log(`reusing Access application for ${domain}`);
}

if (!app?.aud) die("the Access application has no AUD tag");

// --- allow policy ----------------------------------------------------------

if (emails.length === 0) {
  const existing = await api("GET", `/accounts/${account}/access/apps/${app.id}/policies`);
  log(`policy: ${existing?.length ?? 0} existing, no --emails given, leaving it alone`);
} else {
  const existing = await api(
    "GET",
    `/accounts/${account}/access/apps/${app.id}/policies?per_page=100`,
  );
  const policies = existing ?? [];
  const allow = policies.length === 1 && policies[0].decision === "allow" ? policies[0] : null;
  if (policies.length > 0 && !allow) {
    const summary = policies
      .map((p) => `${p.name || p.id || "unnamed"} (${p.decision || "unknown"})`)
      .join(", ");
    die(
      `policy: cannot safely reconcile the attached policies: ${summary}. ` +
        "Explicit --emails requires either no policies or one existing allow policy. " +
        "Manually reconcile extra allow/service-auth/bypass or other attached policies in " +
        "Cloudflare Access, then rerun. No policies were changed and wrangler.jsonc was not wired.",
    );
  }

  const include = emails.map((email) => ({ email: { email } }));
  if (allow) {
    if (!allow.id || allow.reusable) {
      die(
        `policy: cannot safely update "${allow.name || "Allow owners"}" because it is ` +
          `${allow.reusable ? "reusable" : "missing an id"}. Manually replace it with an ` +
          "application-specific allow policy, then rerun. No policies were changed and " +
          "wrangler.jsonc was not wired.",
      );
    }
    if (dryRun) {
      log(`would update allow policy "${allow.name}" for ${emails.join(", ")}`);
    } else {
      const body = { name: allow.name, decision: "allow", include };
      // PUT replaces a policy. Keep its additional restrictions and options
      // while replacing only the include rules with the explicit email list.
      for (const key of [
        "approval_groups",
        "approval_required",
        "exclude",
        "isolation_required",
        "precedence",
        "purpose_justification_prompt",
        "purpose_justification_required",
        "require",
        "session_duration",
      ]) {
        if (allow[key] !== undefined) body[key] = allow[key];
      }
      await api("PUT", `/accounts/${account}/access/apps/${app.id}/policies/${allow.id}`, body);
      log(`policy: updated allow "${allow.name}" for ${emails.join(", ")}`);
    }
  } else if (dryRun) {
    log(`would create an allow policy for ${emails.join(", ")}`);
  } else {
    await api("POST", `/accounts/${account}/access/apps/${app.id}/policies`, {
      name: "Allow owners",
      decision: "allow",
      include,
    });
    log(`policy: created allow for ${emails.join(", ")}`);
  }
}

// --- wire into wrangler.jsonc ---------------------------------------------

if (!dryRun) {
  if (prepared) prepareConfigs(ROOT, {}, { write: true });
  const next = configText
    .replace(/("ACCESS_TEAM_DOMAIN":\s*)"[^"]*"/, `$1"${team}"`)
    .replace(/("ACCESS_AUD":\s*)"[^"]*"/, `$1"${app.aud}"`);
  if (next !== configText) {
    fs.writeFileSync(CONFIG, next);
    log(`updated ${path.relative(ROOT, CONFIG)}`);
  }
  if (usesLocalConfig(ROOT)) syncConfigState(ROOT);
}

console.log(`
Access is configured.
  login: https://${domain}
  team:  ${team}
  aud:   ${app.aud.slice(0, 8)}...

Next: pnpm deploy:runs-dashboard
`);
