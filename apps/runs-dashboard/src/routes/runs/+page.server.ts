import type { Actions } from "@sveltejs/kit";
import { fail, redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { isMockMode } from "#lib/server/mode.js";
import { listRuns, runSources, runYears, shoes } from "#lib/server/queries.js";
import { allTags } from "#lib/server/tags.js";
import { createManualRun, MAX_NOTES, MAX_TITLE } from "#lib/server/run-mutations.js";
import { isIsoDate, readFields } from "#lib/server/forms.js";
import { MAX_TAGS_PER_RUN, normalizeTags, parseTagInput } from "#lib/tags.js";
import { parseSplitsInput } from "#lib/splits.js";
import { parseKmInput, parseTimeInput } from "#lib/format.js";
import { autoRunTitle } from "#lib/title.js";
import { localDate, localToUtcIso } from "#lib/tz.js";
import { toRunView } from "#lib/view.js";

const PAGE_SIZE = 25;

export const load: PageServerLoad = async ({ url, locals }) => {
  const tz = locals.settings.tz;
  const year = Number(url.searchParams.get("year")) || undefined;
  const shoeId = Number(url.searchParams.get("shoe")) || undefined;
  const race = url.searchParams.get("race") === "1";
  const tag = url.searchParams.get("tag") || undefined;
  const source = url.searchParams.get("source") || undefined;
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);

  const [{ runs, total }, years, sources, shoeList, tags] = await Promise.all([
    listRuns(locals.db, {
      year,
      shoeId,
      raceOnly: race,
      tag,
      source,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    runYears(locals.db),
    runSources(locals.db),
    shoes(locals.db),
    allTags(locals.db),
  ]);

  return {
    runs: runs.map((r) => toRunView(r, tz)),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    filters: {
      year: year ?? null,
      shoeId: shoeId ?? null,
      race,
      tag: tag ?? null,
      source: source ?? null,
    },
    options: {
      years,
      sources,
      tags,
      shoes: shoeList.map((s) => ({
        id: s.id,
        label: `${s.brand} ${s.model}${s.nickname ? ` (${s.nickname})` : ""}`,
      })),
    },
    // Options for the "log run" sheet: a manual run is the author of last
    // resort (no GPX to ingest), so the form lives on the list page.
    log: {
      shoes: shoeList.map((s) => ({
        id: s.id,
        label: `${s.brand} ${s.model}${s.nickname ? ` (${s.nickname})` : ""}`,
        retired: s.retired_on != null,
      })),
      tags: tags.map((t) => t.name),
      maxTitle: MAX_TITLE,
      maxNotes: MAX_NOTES,
      maxTags: MAX_TAGS_PER_RUN,
      tz,
      mock: isMockMode(),
    },
  };
};

export const actions: Actions = {
  // Log a run by hand: treadmill, gym, a lost race export. Everything the
  // recorder would normally know is typed by the person who did it - the
  // shoe choice included, so the row lands as source='manual',
  // shoe_source='manual', and future matching rules must leave it alone.
  log: async ({ request, locals }) => {
    const field = await readFields(request);
    const tz = locals.settings.tz;

    // Local wall time -> UTC, in the owner's display timezone.
    const date = field("date");
    const time = field("time");
    if (!isIsoDate(date)) return fail(400, { error: "date must be a real YYYY-MM-DD date" });
    const startedAt = localToUtcIso(date, time, tz);
    if (startedAt == null) return fail(400, { error: "time must look like HH:MM (00:00-23:59)" });

    const km = parseKmInput(field("distance"));
    const distanceM = km == null ? 0 : Math.round(km * 1000);
    if (km == null || distanceM < 100 || distanceM > 500_000) {
      return fail(400, { error: "distance must be between 0.1 and 500 km" });
    }

    const duration = parseTimeInput(field("duration"));
    if (duration == null || duration <= 0) {
      return fail(400, { error: 'duration must look like "35:10" or "1:02:03"' });
    }

    // An empty title gets the same weekday + distance name the ingest Worker
    // would have produced, so a hand-logged run is never "(untitled)".
    const typedTitle = field("title");
    const title =
      typedTitle === "" ? autoRunTitle(localDate(startedAt, tz), distanceM / 1000) : typedTitle;
    if (title.length > MAX_TITLE) {
      return fail(400, { error: `title must be at most ${MAX_TITLE} characters` });
    }
    const notes = field("notes");
    if (notes.length > MAX_NOTES) {
      return fail(400, { error: `notes must be at most ${MAX_NOTES} characters` });
    }

    // Only ids the form offered are accepted, so a hand-made POST cannot
    // point a run at a shoe that does not exist.
    let shoeId: number | null = null;
    const rawShoe = field("shoe");
    if (rawShoe !== "") {
      const candidate = Number(rawShoe);
      if (
        !Number.isInteger(candidate) ||
        !(await shoes(locals.db)).some((s) => s.id === candidate)
      ) {
        return fail(400, { error: "unknown shoe" });
      }
      shoeId = candidate;
    }

    const splitsRaw = field("splits");
    const splits = splitsRaw ? parseSplitsInput(splitsRaw, distanceM / 1000) : [];
    if (splits == null) {
      return fail(400, { error: "splits: one marker per line, `<km> <time>`, times cumulative" });
    }

    const tags = normalizeTags(parseTagInput(field("new_tags")));

    const id = await createManualRun(locals.db, {
      started_at: startedAt,
      duration_s: duration,
      distance_m: distanceM,
      title,
      isRace: field("race") === "1",
      shoeId,
      notes: notes === "" ? null : notes,
      splits: splits.length > 0 ? splits : null,
      tags,
    });

    throw redirect(303, `/runs/${id}`);
  },
};
