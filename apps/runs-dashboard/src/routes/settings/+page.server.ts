import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { MAX_NAME, updateSettings } from "#lib/server/settings.js";
import { isValidTimeZone } from "#lib/tz.js";

// Account preferences the Access JWT does not carry. Authentication itself is
// handled entirely by Cloudflare Access (see hooks.server.ts).
export const load: PageServerLoad = ({ locals }) => ({
  name: locals.settings.name,
  tz: locals.settings.tz,
  email: locals.settings.email,
});

export const actions: Actions = {
  default: async ({ request, locals }) => {
    const data = await request.formData();
    const field = (key: string): string => {
      const value = data.get(key);
      return typeof value === "string" ? value : "";
    };
    const name = field("name").trim();
    const tz = field("tz").trim();

    if (name.length < 1 || name.length > MAX_NAME) {
      return fail(400, { error: `Name must be 1-${MAX_NAME} characters`, name, tz });
    }
    if (!isValidTimeZone(tz)) {
      return fail(400, { error: "Timezone is not a valid IANA zone", name, tz });
    }

    await updateSettings(locals.db, locals.settings.email, { name, tz });
    throw redirect(303, "/");
  },
};
