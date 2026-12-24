import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { isMockMode } from "#lib/server/mode.js";
import { currentPbs, pbHistory } from "#lib/server/queries.js";
import { createPb, MAX_PB_FIELD, updatePb } from "#lib/server/pb-mutations.js";
import { trimPbHistory } from "#lib/pb-history.js";
import { isIsoDate, readFields } from "#lib/server/forms.js";
import { fmtPbTime, parseTimeInput } from "#lib/format.js";
import type { PbCreate } from "#lib/types.js";

export const load: PageServerLoad = async ({ locals }) => {
  const [current, history] = await Promise.all([currentPbs(locals.db), pbHistory(locals.db)]);

  // Group history per distance, flag each entry that lowered the record.
  const groups = new Map<
    number,
    {
      label: string;
      entries: {
        id: number;
        time: string;
        time_s: number;
        achieved_on: string;
        run_id: number | null;
        improved: boolean;
        delta: string | null;
        current: boolean;
        notes: string | null;
      }[];
    }
  >();
  for (const h of history) {
    let g = groups.get(h.distance_m);
    if (!g) {
      g = { label: h.label, entries: [] };
      groups.set(h.distance_m, g);
    }
    const prevBest = g.entries.length ? Math.min(...g.entries.map((e) => e.time_s)) : null;
    const improved = prevBest == null || h.time_s < prevBest;
    g.entries.push({
      id: h.id,
      time: fmtPbTime(h.time_s),
      time_s: h.time_s,
      achieved_on: h.achieved_on,
      run_id: h.run_id,
      improved,
      delta: improved && prevBest != null ? `-${fmtPbTime(prevBest - h.time_s)}` : null,
      current: false,
      notes: h.notes,
    });
  }

  // The current record can be an earlier entry when no later date beat it.
  for (const g of groups.values()) {
    const best = Math.min(...g.entries.map((e) => e.time_s));
    for (const e of g.entries) e.current = e.time_s === best;
    g.entries = trimPbHistory(g.entries, 3);
  }

  return {
    current: current.map((p) => ({
      id: p.id,
      label: p.label,
      time: fmtPbTime(p.time_s),
      achieved_on: p.achieved_on,
      run_id: p.run_id,
    })),
    history: [...groups.entries()]
      .sort(([a], [b]) => a - b)
      .map(([distance_m, g]) => ({
        distance_m,
        label: g.label,
        entries: g.entries,
      })),
    formOptions: {
      maxField: MAX_PB_FIELD,
      mock: isMockMode(),
    },
  };
};

/** Shared validation for ?/add and ?/edit; null = rejected (fail returned). */
function parsePbForm(
  field: (name: string) => string,
): { ok: true; pb: PbCreate } | { ok: false; error: string } {
  const distance = Number(field("distance_m"));
  if (!Number.isInteger(distance) || distance < 100 || distance > 500_000) {
    return { ok: false, error: "distance must be a whole number of meters (100 m .. 500 km)" };
  }
  const label = field("label");
  if (!label) return { ok: false, error: "label is required (e.g. 5k, 10k, marathon)" };
  if (label.length > MAX_PB_FIELD) {
    return { ok: false, error: `label must be at most ${MAX_PB_FIELD} characters` };
  }
  const time = parseTimeInput(field("time"));
  if (time == null || time <= 0) {
    return { ok: false, error: 'time must look like "16:57" or "1:02:03"' };
  }
  const achieved = field("achieved_on");
  if (!isIsoDate(achieved)) return { ok: false, error: "date must be a YYYY-MM-DD date" };

  return {
    ok: true,
    pb: {
      distance_m: distance,
      label,
      time_s: time,
      achieved_on: achieved,
      notes: field("notes") || null,
    },
  };
}

export const actions: Actions = {
  // Record a PB by hand: a chip time, a race that was never ingested, a
  // track time. History is append-only; the current record is derived.
  add: async ({ request, locals }) => {
    const field = await readFields(request);
    const parsed = parsePbForm(field);
    if (!parsed.ok) return fail(400, { error: parsed.error });

    await createPb(locals.db, parsed.pb);
    throw redirect(303, "/pbs");
  },

  // Correct a mis-entered row (time, date, distance, notes). Never deletes.
  edit: async ({ request, locals }) => {
    const field = await readFields(request);
    const id = Number(field("id"));
    if (!Number.isInteger(id) || id <= 0) return fail(400, { error: "unknown entry" });
    const parsed = parsePbForm(field);
    if (!parsed.ok) return fail(400, { error: parsed.error });

    const updated = await updatePb(locals.db, id, parsed.pb);
    if (!updated) return fail(404, { error: "unknown entry" });
    throw redirect(303, "/pbs");
  },
};
