import type { LayoutServerLoad } from "./$types";
import { accessLogoutUrl } from "#lib/server/access.js";

// Expose the account's timezone to the client so the layout can tell when the
// local day rolls over and refresh the date-dependent views.
export const load: LayoutServerLoad = ({ locals, url }) => ({
  tz: locals.settings.tz,
  name: locals.settings.name,
  email: locals.settings.email,
  // null in local dev (no Access in front of vp dev).
  logoutUrl: accessLogoutUrl(url.origin),
});
