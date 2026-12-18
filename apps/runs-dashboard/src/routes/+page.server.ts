import type { PageServerLoad } from "./$types";
import { currentPbs, leanRuns, recentRuns } from "#lib/server/queries.js";
import { fmtPbTime } from "#lib/format.js";
import { toRunView } from "#lib/view.js";

// The overview tiles + bar-chart breakdowns are derived on the client from the
// lean runs and the owner's timezone, so navigating between weeks is instant
// and does not re-query D1. Only the genuinely per-run formatted bits (recent
// runs list, current PBs) stay server-side.
export const load: PageServerLoad = async ({ locals }) => {
  const tz = locals.settings.tz;
  const [runs, recent, pbs] = await Promise.all([
    leanRuns(locals.db),
    recentRuns(locals.db, 5),
    currentPbs(locals.db),
  ]);

  return {
    runs,
    tz,
    recent: recent.map((r) => toRunView(r, tz)),
    pbs: pbs.map((p) => ({
      id: p.id,
      label: p.label,
      time: fmtPbTime(p.time_s),
      achieved_on: p.achieved_on,
      run_id: p.run_id,
    })),
  };
};
