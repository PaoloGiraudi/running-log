import { dev } from "$app/env";
import { error } from "@sveltejs/kit";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { env } from "cloudflare:workers";

// Authentication is delegated to Cloudflare Access.
//
// The Worker is only reachable through a hostname that has an Access
// application attached (custom domain required - Access does not cover
// *.workers.dev). Access runs the login (one-time PIN, SSO, MFA) and injects
// a signed `Cf-Access-Jwt-Assertion` header. This module verifies that JWT
// against the team's JWKS and extracts the account email. There are no
// passwords, session cookies or login routes in this app.
//
// Fail-closed rules:
//   - dev: no Access in front of `vp dev`, so a fixed local identity is used.
//   - production with ACCESS_TEAM_DOMAIN or ACCESS_AUD missing: 503, never an
//     open door. A misconfigured deployment is loud, not public.
//   - production with a missing/invalid token: 403.

export interface Identity {
  email: string;
}

const rawTeamDomain = (): string => env.ACCESS_TEAM_DOMAIN ?? "";
const rawAudience = (): string => env.ACCESS_AUD ?? "";

/** Normalize a team domain: strip scheme, trailing slash and /cdn-cgi paths. */
function normalizeTeamDomain(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
}

export function isAccessConfigured(): boolean {
  return Boolean(rawTeamDomain() && rawAudience());
}

export function accessTeamDomain(): string {
  return normalizeTeamDomain(rawTeamDomain());
}

// Sign out on the TEAM domain, not the app domain. The app-domain endpoint
// clears only the application cookie, after which Access re-issues a token from
// the still-valid team SSO session and the dashboard simply reloads. The team
// endpoint revokes the session; without an absolute `returnTo` it 404s, so
// build one from the request origin.
export function accessLogoutUrl(origin: string): string | null {
  if (!isAccessConfigured()) return null;
  return `https://${accessTeamDomain()}/cdn-cgi/access/logout?returnTo=${encodeURIComponent(`${origin}/`)}`;
}

// jose caches the fetched key set internally; one JWKS per team domain per
// isolate is enough.
const keySets = new Map<string, JWTVerifyGetKey>();

function keySet(teamDomain: string): JWTVerifyGetKey {
  let set = keySets.get(teamDomain);
  if (!set) {
    set = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    keySets.set(teamDomain, set);
  }
  return set;
}

/**
 * Verify the Access assertion on a request, or throw an HttpError.
 */
export async function authenticateRequest(request: Request): Promise<Identity> {
  if (!isAccessConfigured()) {
    if (dev) return { email: "dev@localhost" };
    throw error(
      503,
      "Cloudflare Access is not configured. Set ACCESS_TEAM_DOMAIN and ACCESS_AUD, " +
        "and put this hostname behind an Access application (see SETUP.md).",
    );
  }

  const teamDomain = accessTeamDomain();
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) {
    throw error(
      403,
      "Missing Cloudflare Access token. This hostname is not behind an Access application, " +
        "or you are not signed in.",
    );
  }

  let email: string | null = null;
  try {
    const { payload } = await jwtVerify(token, keySet(teamDomain), {
      issuer: `https://${teamDomain}`,
      audience: rawAudience(),
    });
    const claim = payload.email ?? payload.sub ?? payload.common_name;
    email = typeof claim === "string" && claim.length > 0 ? claim : null;
  } catch (cause) {
    // Never echo token details to the client. Log the expected values (public)
    // and the verification error: a renamed team domain shows up here as a
    // JWKS 404 plus an issuer mismatch.
    console.error("cloudflare access: JWT verification failed", {
      issuer: `https://${teamDomain}`,
      audience: rawAudience(),
      error: cause instanceof Error ? cause.message : String(cause),
    });
    throw error(403, "Invalid Cloudflare Access token.");
  }

  if (!email || email.length > 254) {
    throw error(403, "Cloudflare Access token has no identity claim.");
  }
  return { email: email.toLowerCase() };
}
