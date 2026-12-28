import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { MAX_NAME, updateSettings } from "#lib/server/settings.js";
import { isValidTimeZone } from "#lib/tz.js";
import { MAX_SHOE_TARGET_KM, MIN_SHOE_TARGET_KM, parseShoeTargetKm } from "#lib/shoes.js";

// Account preferences the Access JWT does not carry. Authentication itself is
// handled entirely by Cloudflare Access (see hooks.server.ts).
export const load: PageServerLoad = ({ locals }) => ({
  name: locals.settings.name,
  tz: locals.settings.tz,
  shoe_target_km: locals.settings.shoe_target_km,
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
    const shoeTargetRaw = field("shoe_target_km");
    const shoeTarget = parseShoeTargetKm(shoeTargetRaw);

    if (name.length < 1 || name.length > MAX_NAME) {
      return fail(400, {
        error: `Name must be 1-${MAX_NAME} characters`,
        name,
        tz,
        shoe_target_km: shoeTargetRaw,
      });
    }
    if (!isValidTimeZone(tz)) {
      return fail(400, {
        error: "Timezone is not a valid IANA zone",
        name,
        tz,
        shoe_target_km: shoeTargetRaw,
      });
    }
    if (shoeTarget == null) {
      return fail(400, {
        error: `Shoe target must be a whole number of km between ${MIN_SHOE_TARGET_KM} and ${MAX_SHOE_TARGET_KM}`,
        name,
        tz,
        shoe_target_km: shoeTargetRaw,
      });
    }

    await updateSettings(locals.db, locals.settings.email, {
      name,
      tz,
      shoe_target_km: shoeTarget,
    });
    throw redirect(303, "/");
  },
};
