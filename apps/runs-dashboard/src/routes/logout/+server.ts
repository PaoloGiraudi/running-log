import { redirect, type RequestHandler } from "@sveltejs/kit";
import { accessLogoutUrl } from "#lib/server/access.js";

// Signing out is an Access concern: redirect to the app-domain logout endpoint
// so Cloudflare clears the authorization cookie and returns to the app, which
// then challenges for a new login. In local dev there is no Access session, so
// this is just a hop back to the dashboard.
export const POST: RequestHandler = async ({ url }) => {
  throw redirect(303, accessLogoutUrl(url.origin) ?? "/");
};
