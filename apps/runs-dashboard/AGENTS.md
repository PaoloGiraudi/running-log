# AGENTS.md - runs-dashboard

Web UI over the running data in the `runs` Cloudflare D1 database (schema:
`migrations/runs/`). SvelteKit + Svelte 5 + TypeScript, headless UI primitives
from `@human-kit/ui` styled with vanilla CSS (variables in
`src/lib/styles/tokens.css`), deploys to Cloudflare Workers as an installable
PWA. Deployment is manual: `pnpm deploy:runs-dashboard` from the project root;
see `SETUP.md`.

The ingest Worker is the author of GPS runs. This app logs the runs with no
GPX to export (treadmill, gym - the "Log run" form), corrects any run after
the fact (title, shoe, notes, race flag, tags) and owns `settings`; it never
deletes runs.

## Architecture

- Pages: overview tiles, runs list (filters + pagination, "Log run" for
  manual/treadmill runs), run detail
  (Leaflet map, per-km splits or interval panel - see below - parsed on
  demand from `runs.gpx`, plus the run editor), stats (weekly/monthly mileage,
  cumulative km, pace trend, yearly totals), shoes (mileage vs the account's
  default km target with per-pair overrides, add/edit a pair), PBs (current +
  full history, record/correct an
  entry; standard-distance efforts are detected automatically from GPS tracks
  and entered splits), settings (name, timezone and default shoe target).
- **Log run** (`LogRunSheet.svelte` + the runs page `?/log` action): distance,
  duration and shoe are the whole form; date and start time default to _now_
  in the owner's timezone (native date/time inputs) and sit with tags, notes,
  splits and the race flag under a "Date, time and details" disclosure. The
  title is pre-filled with the ingest-style weekday + distance name
  (`src/lib/title.ts`, e.g. `Sunday 7.2k`) and tracks date/distance until it is
  typed over; the action generates the same name when the field is blank, so a
  manual run is never "(untitled)". Saving lands on the new run's detail page.
- **Tests**: pure logic lives in `src/**/*.test.ts` (Vitest, Node); the log
  sheet's defaults, auto-title and disclosure are exercised in
  `tests/browser/` (Vitest Browser Mode, real Chromium, Playwright provider);
  the server-action round trip - log, reject, edit, double-submit, phone
  layout - is in `tests/e2e/` (Playwright against a mock-mode `vp dev`).
- **UI primitives** (`@human-kit/ui`): every interactive control is a headless
  human-kit component skinned with the app's CSS tokens and `data-*` state
  attributes - `Button`, `Input`, `TextArea`, `Checkbox`, `Select`,
  `ToggleGroup` (`Segmented.svelte`), `Collapsible` (the log-run disclosure),
  `Drawer` (`Sheet.svelte`), `Progress` (shoe mileage and split pace bars),
  `Table` (PB history and run-detail splits/intervals), and `Chart` with the
  band scale (`BarChart.svelte`). Read the matching page in
  `node_modules/@human-kit/ui/docs/` before changing one. Shared field,
  select, button and data-table styles live in `src/lib/styles/app.css`.
  Tailwind is deliberately not used: the existing token CSS already owns the
  look and human-kit is headless, so a few helper classes are enough.
- **Sheets** (`Sheet.svelte`, composed by the four `*Sheet.svelte`): the four
  forms open in a human-kit `Drawer` - a right-hand panel on desktop, a
  bottom sheet under 720px, swapped at the 720px breakpoint. The primitive owns
  the drag/swipe gesture, modality, focus trap, scroll lock and software
  keyboard inset (`VirtualKeyboardProvider`); `Sheet.svelte` owns the app
  chrome (trigger, pinned head, app tokens) and the side-specific translate
  styles. Actions `redirect` on success and the enhance callback closes the
  sheet _before_ applying the navigation; a `fail` keeps it open with the error
  inline and the typed values intact.
- **Tags** (`src/lib/tags.ts`, `src/lib/server/tags.ts`): free-form labels on a
  run (`race`, `intervals`, `treadmill`) stored in `tags` + `run_tags`, so a
  new kind of run is a row, not a migration. Names are normalized (trimmed,
  lowercased, max 24 chars, letters, digits, spaces, dash, underscore) and
  capped at 8 per run. Tags with no runs are pruned. The runs list filters by
  tag (`?tag=treadmill`).
- **Run editor** (`src/routes/runs/[id]/+page.server.ts`): one form action
  (`?/edit`) updates the run's own numbers and clock - distance, time, date and
  start time - plus title, shoe, notes, race flag and tags. Time is typed as
  minutes + seconds (number inputs, no alphabetic keyboard) and submitted as
  the familiar `M:SS` / `H:MM:SS` string. Distance is prefilled to two decimal
  places (e.g. `5.13`), accepts meter precision such as `5.125` without HTML
  step validation, and an untouched field keeps the exact stored metres.
  Submitting the form sets
  `runs.shoe_source='manual'`, so future matching rules must not overwrite a
  human choice (including a deliberate "no shoe"). The detail page also trusts
  the stored `duration_s` unless it still equals the GPX's raw first-to-last
  span (a pre-pause-fix import), so a correction always shows.
- **Splits** (`src/lib/runmath.ts` + `src/lib/splits.ts`): per-km rows with
  split time, cumulative time, pace with a comparison bar, and elevation gain.
  Times are **moving** time, the same basis as the duration tile, so pauses and
  recording gaps do not inflate a kilometer; the final partial split is
  included when it covers >= 100m. Elevation comes from `<ele>`, smoothed over
  +/-2 trackpoints and only counted past a 1.5m hysteresis threshold, so
  altimeter noise cannot accumulate ascent. `runElevation` also powers the
  ascent/descent tile when the splits table is replaced by the intervals
  panel. Stored (manual) splits are cumulative times from the user and carry
  no elevation. Unit tests: `runmath.test.ts`, `splits.test.ts`.
- **Interval detection** (`src/lib/runmath.ts`): when a run's GPX shows a
  repeated fast/recovery pattern, the run detail page replaces per-km splits
  with an intervals panel (reps/work/rest tiles, warmup-rep-rest-cooldown
  table; rests that moved show distance and pace too, standing rests show
  duration only). Detection is speed-threshold based and cadence adaptive.
  A rest between reps counts when it is a genuine recording gap - FitoTrack
  logs no trackpoints while stationary, so a real stop covers almost no
  ground - OR a slow moving recovery: at least 10s long, at or below
  `recoveryCeilingMs` (2.6 m/s, ~6:25/km) and under `contrastFactor` x the
  neighbouring reps' speed. That covers walk-downs (hill sprints) and
  jog/walk recoveries (general intervals), while a merely-slower "recovery"
  (a normal run's pace variation) still rejects the session, so steady/easy
  runs never misfire. Rep boundaries are widened to where speed crosses
  `boundaryFactor` x the work threshold, so a 40s hill sprint reads ~40s
  instead of just its fastest core. The time tile prefers FitoTrack's
  embedded `activeDuration` (moving time; absent in v16.3+ exports) and
  falls back to `computeMovingTime`. The pace tile is derived from the same
  moving time so duration and pace stay on the same pause-excluded basis.
  Unit tests: `src/lib/runmath.test.ts` via `vp test`.

### Data access (D1)

- The Worker binds D1 as `DB`. Code reads it through `cloudflare:workers`
  (`env.DB`), which the Cloudflare adapter wires in both dev (wrangler platform
  proxy over `.wrangler/state` and `.env`) and production. There is no
  module-level client and no connection string.
- `src/lib/server/db.ts` is the only place that touches the binding
  (`requireDb`, `queryAll`, `queryFirst`, `execute`, `executeBatch`). The
  structural types in `d1.ts` avoid pulling in `@cloudflare/workers-types`;
  `src/cloudflare-workers.d.ts` declares the minimal `cloudflare:workers`
  module.
- Every query function in `src/lib/server/queries.ts` takes the `D1Database`
  as its first argument. No hidden globals, so a future per-user database is a
  call-site change, not a rewrite.
- **Writes**: `runs` + `run_tags` through the run editor
  (`src/lib/server/run-mutations.ts`, `src/lib/server/tags.ts`), manual runs
  through the runs list "Log run" form (`createManualRun`: `source='manual'`,
  `shoe_source='manual'`, no `gpx`, no `external_id`, optional cumulative
  splits), `tags` via those editors, `shoes` via the /shoes page
  (`src/lib/server/shoe-mutations.ts`
  - create + edit; ingest only reads the default shoe), `personal_bests` via
    the /pbs page (`src/lib/server/pb-mutations.ts` - create + correct manual
    rows) and the automatic detector (`src/lib/server/pb-sync.ts` - analyses
    a bounded number of unchecked runs per request, one by default, committing
    each run atomically so a backlog drains across requests without exceeding
    Worker CPU limits; uses moving-time fastest windows from GPX or entered
    splits, skips interval sessions and impossible efforts, and writes
    `source='auto'` rows keyed to the run; editing an auto row promotes it to
    manual), and `settings`
    (name/timezone/shoe target). PB history tables show at most three rows per distance,
    always including the current record. `shoes.is_default` is the
    one pair assigned to new ingest runs (checkbox on the Shoes page; the
    partial unique index enforces at most one). The app never deletes runs
    and never deletes shoes or manual PBs. In mock mode every write path works in
    memory and resets when the dev server restarts.
- The `settings` row is auto-created on first request per Access email. Its
  timezone seeds from `request.cf.timezone`, its `shoe_target_km` seeds from the
  `DEFAULT_SHOE_TARGET_KM` Worker var (700 when unset), and both are editable at
  `/settings`. A shoe's `target_km` is nullable: NULL inherits the account
  default, otherwise it overrides it for that pair.

### Authentication (Cloudflare Access)

- This app has **no password, session cookie or login route**. It must run
  behind a Cloudflare Access application on a custom domain (Access does not
  cover `*.workers.dev`).
- Access authenticates the visitor and injects `Cf-Access-Jwt-Assertion`.
  `src/lib/server/access.ts` verifies it with `jose` against the team JWKS
  (`iss` + `aud`) on every request, extracts the email, and exposes it as
  `locals.user`. This is defense in depth: Access already gates the hostname.
- Fail-closed: dev uses a fixed `dev@localhost` identity (no Access in front of
  `vp dev`); production with `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` unset returns
  503; a missing or invalid token returns 403.
- `hooks.server.ts` resolves the binding, the identity and the settings row
  before any load runs, so loaders use `locals.settings.tz` directly.
- Logout clears local caches/service workers in the layout and navigates
  directly to the Access team logout URL passed as `data.logoutUrl` (a `<form>`
  POST redirect would be blocked by CSP `form-action 'self'` in production).
  In local dev there is no Access URL, so it navigates to `/`.
- `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` live under `vars` in the rendered
  `wrangler.jsonc` (tracked neutral defaults are in `wrangler.template.jsonc`).
  They are public identifiers, not secrets; `pnpm run setup` or
  `pnpm run access:setup` can write them. There are no Worker secrets for this
  app. `scripts/access-setup.mjs` automates the app + policy + AUD wiring with
  a dedicated Cloudflare API token (the wrangler OAuth token cannot touch
  Access).

### Development

From the repo root:

1. `pnpm install && pnpm run setup --local-only` (renders the gitignored local
   Wrangler configs, creates the local D1 and applies `migrations/runs`).
2. Create `apps/runs-dashboard/.dev.vars` (gitignored) so local dev does not
   demand a Cloudflare Access JWT:
   ```
   ACCESS_TEAM_DOMAIN=
   ACCESS_AUD=
   ```
   The empty values override the `vars` in `wrangler.jsonc`; dev then uses the
   fixed `dev@localhost` identity. Add `MOCK_DATA=1` there for deterministic
   fixtures instead of the local database (mock-mode edits are in-memory and
   reset when the dev server restarts).
3. `pnpm dev:runs-dashboard`.
4. `pnpm run check:runs-dashboard` (svelte-check), `pnpm run test:runs-dashboard`
   (Vitest: the unit suites plus the sheet interactions in `tests/browser`;
   install Chromium once with
   `pnpm --filter runs-dashboard exec playwright install chromium`),
   `pnpm run test:e2e:runs-dashboard` (Playwright against a mock-mode
   `vp dev`; requires `MOCK_DATA=1` and empty `ACCESS_*` in `.dev.vars` - the
   suite refuses to run otherwise), `pnpm run build:runs-dashboard` (adapter
   build).

The rendered `wrangler.jsonc` uses smart placement (keeps SQL close to the D1
primary) and the `DB` + `ASSETS` bindings. The `database_id` placeholder is
replaced by `pnpm run setup`. No `nodejs_compat`: the app only uses Web APIs
and WebCrypto (via `jose`).
