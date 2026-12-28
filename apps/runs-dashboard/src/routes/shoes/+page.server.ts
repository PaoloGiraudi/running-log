import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { isMockMode } from "#lib/server/mode.js";
import { shoeMileage, shoes } from "#lib/server/queries.js";
import { createShoe, MAX_SHOE_FIELD, updateShoe } from "#lib/server/shoe-mutations.js";
import { isIsoDate, readFields } from "#lib/server/forms.js";
import { localDate } from "#lib/tz.js";
import type { ShoeCreate } from "#lib/types.js";
import { MAX_SHOE_TARGET_KM, MIN_SHOE_TARGET_KM, parseShoeTargetKm } from "#lib/shoes.js";

export const load: PageServerLoad = async ({ locals }) => {
  const tz = locals.settings.tz;
  const defaultTargetKm = locals.settings.shoe_target_km;
  const [mileage, all] = await Promise.all([shoeMileage(locals.db), shoes(locals.db)]);

  const meta = new Map(all.map((s) => [s.id, s]));
  const active = mileage.filter((s) => s.retired_on == null);
  const retired = mileage.filter((s) => s.retired_on != null);

  // Display fields plus the raw ones the edit form prefills.
  const mapShoe = (s: (typeof mileage)[number]) => ({
    id: s.id,
    label: `${s.brand} ${s.model}${s.nickname ? ` (${s.nickname})` : ""}`,
    km: s.total_km,
    runs: s.runs,
    targetKm: meta.get(s.id)?.target_km ?? defaultTargetKm,
    lastUsed: s.last_used ? localDate(s.last_used, tz) : "never",
    brand: meta.get(s.id)?.brand ?? s.brand,
    model: meta.get(s.id)?.model ?? s.model,
    nickname: meta.get(s.id)?.nickname ?? null,
    purchased_on: meta.get(s.id)?.purchased_on ?? null,
    retired_on: s.retired_on,
    is_default: meta.get(s.id)?.is_default ?? 0,
    target_km: meta.get(s.id)?.target_km ?? null,
    isDefault: meta.get(s.id)?.is_default === 1,
    notes: meta.get(s.id)?.notes ?? null,
  });

  return {
    active: active.map(mapShoe),
    retired: retired.map(mapShoe),
    formOptions: {
      maxField: MAX_SHOE_FIELD,
      mock: isMockMode(),
      defaultTargetKm,
    },
  };
};

/** Shared validation for ?/add and ?/edit; null = rejected (fail returned). */
function parseShoeForm(
  field: (name: string) => string,
): { ok: true; shoe: ShoeCreate } | { ok: false; error: string } {
  const brand = field("brand");
  const model = field("model");
  if (!brand || !model) return { ok: false, error: "brand and model are required" };
  if ([brand, model, field("nickname")].some((v) => v.length > MAX_SHOE_FIELD)) {
    return { ok: false, error: `text fields must be at most ${MAX_SHOE_FIELD} characters` };
  }
  const purchased = field("purchased_on");
  if (purchased && !isIsoDate(purchased)) {
    return { ok: false, error: "purchased on must be a YYYY-MM-DD date" };
  }
  const retired = field("retired_on");
  if (retired && !isIsoDate(retired)) {
    return { ok: false, error: "retired on must be a YYYY-MM-DD date" };
  }
  const target = parseShoeTargetKm(field("target_km"));
  if (target === undefined) {
    return {
      ok: false,
      error: `target must be a whole number of km between ${MIN_SHOE_TARGET_KM} and ${MAX_SHOE_TARGET_KM}, or empty for the default`,
    };
  }
  return {
    ok: true,
    shoe: {
      brand,
      model,
      nickname: field("nickname") || null,
      purchased_on: purchased || null,
      is_default: field("is_default") === "1" && !retired ? 1 : 0,
      target_km: target,
      notes: field("notes") || null,
    },
  };
}

export const actions: Actions = {
  // A new pair joins the rotation: the only way to create shoes, since the
  // ingest Worker never touches this table.
  add: async ({ request, locals }) => {
    const field = await readFields(request);
    const parsed = parseShoeForm(field);
    if (!parsed.ok) return fail(400, { error: parsed.error });

    await createShoe(locals.db, parsed.shoe);
    throw redirect(303, "/shoes");
  },

  // Correct a pair, retire it (`retired_on` set) or bring it back (empty date).
  edit: async ({ request, locals }) => {
    const field = await readFields(request);
    const id = Number(field("id"));
    if (!Number.isInteger(id) || id <= 0) return fail(400, { error: "unknown shoe" });
    const parsed = parseShoeForm(field);
    if (!parsed.ok) return fail(400, { error: parsed.error });
    const retired = field("retired_on");

    const updated = await updateShoe(locals.db, id, {
      ...parsed.shoe,
      retired_on: retired || null,
    });
    if (!updated) return fail(404, { error: "unknown shoe" });
    throw redirect(303, "/shoes");
  },
};
