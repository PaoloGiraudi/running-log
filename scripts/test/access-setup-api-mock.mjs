// Loaded with `node --import` by access-setup.test.mjs. Keeps Cloudflare API
// fixtures in local JSON files so each CLI invocation exercises the real script.
import fs from "node:fs";

const stateFile = process.env.ACCESS_SETUP_TEST_STATE;
const callsFile = process.env.ACCESS_SETUP_TEST_CALLS;
if (!stateFile || !callsFile) throw new Error("access API mock requires state and calls files");

function readState() {
  return JSON.parse(fs.readFileSync(stateFile, "utf8"));
}

function writeState(state) {
  fs.writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
}

function response(result, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    json: async () =>
      status === 200
        ? { success: true, errors: [], messages: [], result }
        : {
            success: false,
            errors: [{ message: `Unexpected ${result}` }],
            messages: [],
            result: null,
          },
  };
}

globalThis.fetch = async (url, init = {}) => {
  const state = readState();
  const method = init.method ?? "GET";
  const pathname = new URL(url).pathname;
  const body = init.body ? JSON.parse(init.body) : undefined;
  fs.appendFileSync(callsFile, `${JSON.stringify({ method, pathname, body })}\n`);

  if (init.headers?.Authorization !== "Bearer test-token") {
    return response("invalid authorization", 401);
  }

  const base = `/client/v4/accounts/${state.account}/access`;
  if (method === "GET" && pathname === `${base}/organizations`) {
    return response({ auth_domain: state.team });
  }
  if (method === "GET" && pathname === `${base}/identity_providers`) {
    return response(state.idps);
  }
  if (method === "POST" && pathname === `${base}/identity_providers`) {
    const created = { id: `otp-${state.idps.length + 1}`, ...body };
    state.idps.push(created);
    writeState(state);
    return response(created);
  }
  if (method === "GET" && pathname === `${base}/apps`) {
    return response(state.apps);
  }
  if (method === "POST" && pathname === `${base}/apps`) {
    const id = `app-${state.apps.length + 1}`;
    const created = { id, aud: `aud-${id}-1234567890`, ...body };
    state.apps.push(created);
    state.policies[id] = [];
    writeState(state);
    return response(created);
  }

  const policiesPath = new RegExp(`^${base}/apps/([^/]+)/policies$`);
  const policiesMatch = policiesPath.exec(pathname);
  if (policiesMatch) {
    const appId = policiesMatch[1];
    const policies = state.policies[appId];
    if (!policies) return response("unknown application", 404);
    if (method === "GET") return response(policies);
    if (method === "POST") {
      const created = { id: `policy-${state.nextPolicyId++}`, ...body };
      policies.push(created);
      writeState(state);
      return response(created);
    }
  }

  const policyPath = new RegExp(`^${base}/apps/([^/]+)/policies/([^/]+)$`);
  const policyMatch = policyPath.exec(pathname);
  if (policyMatch && method === "PUT") {
    const [, appId, policyId] = policyMatch;
    const policies = state.policies[appId] ?? [];
    const index = policies.findIndex((policy) => policy.id === policyId);
    if (index < 0) return response("unknown policy", 404);
    policies[index] = { ...policies[index], ...body };
    writeState(state);
    return response(policies[index]);
  }

  return response(`${method} ${pathname}`, 404);
};
