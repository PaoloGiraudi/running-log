import type { Handle } from "@sveltejs/kit/hooks";
import { env } from "cloudflare:workers";
import { authenticateRequest } from "#lib/server/access.js";
import { requireDb } from "#lib/server/db.js";
import { PB_SYNC_PER_REQUEST, syncPendingRunPbs } from "#lib/server/pb-sync.js";
import { getSettings } from "#lib/server/settings.js";

// Every request is authenticated before the app runs.
//
// Authentication is Cloudflare Access: there is no login route, no cookie and
// no password here. Access verifies the visitor and forwards a signed JWT;
// access.ts verifies it again (defense in depth) and yields the account email.
// Without Access configured, production fails closed with a 503 and local dev
// uses a fixed dev identity.

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.db = requireDb();
  event.locals.user = await authenticateRequest(event.request);

  // Seed the timezone and shoe target from deployment defaults on first sight;
  // the row (and any later /settings choice) wins afterwards.
  const cf = (event.request as Request & { cf?: { timezone?: string } }).cf;
  event.locals.settings = await getSettings(
    event.locals.db,
    event.locals.user.email,
    cf?.timezone,
    env.DEFAULT_SHOE_TARGET_KM,
  );

  // Pick up newly ingested/edited runs before any page load queries PBs. Keep
  // this bounded per request: Cloudflare Workers have a small CPU budget per
  // invocation, so a backlog drains over successive requests instead of
  // parsing every pending GPX track (and failing the page) in one go.
  if (event.request.method === "GET") {
    await syncPendingRunPbs(event.locals.db, event.locals.settings.tz, PB_SYNC_PER_REQUEST);
  }

  const res = await resolve(event);
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("referrer-policy", "no-referrer-when-downgrade");
  res.headers.set("x-robots-tag", "noindex, nofollow");
  res.headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  // Everything resolved by the Worker is authenticated dynamic HTML/data;
  // static ASSETS are served separately and explicitly precached by the
  // service worker. Keep personal responses out of browser and shared caches.
  res.headers.set("cache-control", "private, no-store");
  if (event.url.protocol === "https:") {
    res.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains");
  }
  return res;
};
