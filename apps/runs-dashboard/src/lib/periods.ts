// Period-based bar breakdowns. For a given period granularity
// (week/month/year/all-time) we emit one bar per bucket with the bucket's
// total km and run count, plus a `highlight` flag on the bucket containing
// "today" (in DISPLAY_TZ) so the chart can mark the active slot.
//
// Each navigable period accepts a non-positive offset: 0 = the current
// week/month/year, -1 = the previous one, -2 = two ago, and so on. The "all"
// view has no navigation (it spans all history).

import type { Bar, LeanRun } from "#lib/types.js";
import {
  addDays,
  addMonths,
  daysInMonth,
  localDate,
  localMidnightUtcMs,
  mondayOf,
  todayLocal,
} from "#lib/tz.js";
import { fmtDuration, fmtKm, fmtPace } from "#lib/format.js";

const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Lower bound (negative, or 0) for how far back a given period can navigate,
 *  given the first run's local date. 0 means only the current period is allowed. */
export function minOffset(
  period: "week" | "month" | "year",
  firstRunLocalDate: string,
  todayLocalDate: string,
): number {
  if (period === "week") {
    const firstMonday = mondayOf(firstRunLocalDate);
    const thisMonday = mondayOf(todayLocalDate);
    return Math.floor((Date.parse(firstMonday) - Date.parse(thisMonday)) / (7 * 86400000));
  }
  if (period === "month") {
    const first = firstRunLocalDate.slice(0, 7);
    const cur = todayLocalDate.slice(0, 7);
    return monthsBetween(cur, first);
  }
  // year
  return +firstRunLocalDate.slice(0, 4) - +todayLocalDate.slice(0, 4);
}

function monthsBetween(fromYm: string, toYm: string): number {
  return (+toYm.slice(0, 4) - +fromYm.slice(0, 4)) * 12 + (+toYm.slice(5, 7) - +fromYm.slice(5, 7));
}

interface Bucket {
  label: string;
  km: number;
  runs: number;
  current?: boolean;
}

function toBars(buckets: Bucket[]): Bar[] {
  return buckets.map((b) => ({
    label: b.label,
    value: Math.round(b.km * 10) / 10,
    title: `${b.label} · ${b.km.toFixed(1)} km · ${b.runs} run${b.runs === 1 ? "" : "s"}`,
    highlight: b.current,
  }));
}

export interface PeriodOffsets {
  week?: number;
  month?: number;
  year?: number;
}

export interface PeriodBreakdown {
  week: Bar[]; // Mo..Su of the displayed ISO week
  month: Bar[]; // days 1..N of the displayed month
  year: Bar[]; // jan..dec of the displayed year
  all: Bar[]; // one bar per year with runs (never offset)
}

export function periodBreakdowns(
  runs: LeanRun[],
  tz: string,
  offsets: PeriodOffsets = {},
): PeriodBreakdown {
  const weekOffset = offsets.week ?? 0;
  const monthOffset = offsets.month ?? 0;
  const yearOffset = offsets.year ?? 0;

  const dated = runs.map((r) => ({ r, d: localDate(r.started_at, tz) }));
  const today = todayLocal(tz);

  // ---- week: Mo..Su of the displayed week ----
  const monday = mondayOf(today);
  const weekMonday = addDays(monday, 7 * weekOffset);
  const weekDays: Bucket[] = [];
  for (let i = 0; i < 7; i++) {
    const ds = addDays(weekMonday, i);
    weekDays.push({ label: DOW[i], km: 0, runs: 0, current: weekOffset === 0 && ds === today });
  }
  const weekIdx = new Map(weekDays.map((_, i) => [addDays(weekMonday, i), i] as const));
  for (const { r, d } of dated) {
    const i = weekIdx.get(d);
    if (i != null) {
      weekDays[i].km += r.distance_m / 1000;
      weekDays[i].runs++;
    }
  }

  // ---- month: all days 1..N of the displayed month, sparse x-axis labels ----
  // One bar per day for the whole month (always 28/30/31). Only the middle
  // day of each maximal cluster of consecutive run days gets an x-axis
  // label, so the ticks never overlap on mobile.
  const displayedMonth = addMonths(today.slice(0, 7), monthOffset);
  const nDays = daysInMonth(displayedMonth);
  const monthDays: Bucket[] = [];
  const monthIdx = new Map<string, number>();
  for (let i = 1; i <= nDays; i++) {
    const ds = `${displayedMonth}-${String(i).padStart(2, "0")}`;
    monthIdx.set(ds, monthDays.length);
    monthDays.push({
      label: String(i),
      km: 0,
      runs: 0,
      current: monthOffset === 0 && ds === today,
    });
  }
  for (const { r, d } of dated) {
    const i = monthIdx.get(d);
    if (i != null) {
      monthDays[i].km += r.distance_m / 1000;
      monthDays[i].runs++;
    }
  }
  const monthBars = sparseMonthLabels(monthDays);

  // ---- year: jan..dec of the displayed year ----
  const displayedYear = String(+today.slice(0, 4) + yearOffset);
  const yearMonths: Bucket[] = [];
  const yearIdx = new Map<string, number>();
  for (let i = 0; i < 12; i++) {
    const key = `${displayedYear}-${String(i + 1).padStart(2, "0")}`;
    yearIdx.set(key, yearMonths.length);
    yearMonths.push({
      label: MONTHS[i],
      km: 0,
      runs: 0,
      current: yearOffset === 0 && key === today.slice(0, 7),
    });
  }
  for (const { r, d } of dated) {
    const i = yearIdx.get(d.slice(0, 7));
    if (i != null) {
      yearMonths[i].km += r.distance_m / 1000;
      yearMonths[i].runs++;
    }
  }

  // ---- all-time: one bar per year that has runs ----
  const yearMap = new Map<string, Bucket>();
  for (const { r, d } of dated) {
    const y = d.slice(0, 4);
    const v = yearMap.get(y) ?? { label: y, km: 0, runs: 0 };
    v.km += r.distance_m / 1000;
    v.runs++;
    yearMap.set(y, v);
  }
  const yearBars: Bucket[] = [...yearMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, v]) => ({ ...v, label: year, current: year === today.slice(0, 4) }));

  return {
    week: toBars(weekDays),
    month: monthBars,
    year: toBars(yearMonths),
    all: toBars(yearBars),
  };
}

/** Label the first and last days plus every fifth day in between, so a month
 *  chart always shows its full span without overlapping ticks on mobile.
 *  All N day bars are kept; only x-axis labels are sparsified. */
function sparseMonthLabels(days: Bucket[]): Bar[] {
  const n = days.length;
  const labelled = new Set<number>();
  labelled.add(0);
  labelled.add(n - 1);
  for (let i = 4; i < n - 1; i += 5) labelled.add(i);

  return days.map((b, i) => ({
    label: labelled.has(i) ? String(i + 1) : "",
    value: Math.round(b.km * 10) / 10,
    title:
      b.runs > 0
        ? `${b.label} · ${b.km.toFixed(1)} km · ${b.runs} run${b.runs === 1 ? "" : "s"}`
        : undefined,
    highlight: b.current,
  }));
}

// Period tiles (distance / runs / time / avg pace) for the overview. Computed
// client-side from the lean runs so week navigation needs no server round-trip.

export interface PeriodTile {
  km: string;
  runs: string;
  time: string;
  pace: string;
}

export interface PeriodTiles {
  week: PeriodTile;
  month: PeriodTile;
  year: PeriodTile;
  all: PeriodTile;
}

function tileBounded(runs: LeanRun[], fromUtcMs: number, toUtcMs: number): PeriodTile {
  const sel = runs.filter((r) => {
    const t = Date.parse(r.started_at);
    return t >= fromUtcMs && t < toUtcMs;
  });
  const m = sel.reduce((s, r) => s + r.distance_m, 0);
  const s = sel.reduce((t, r) => t + r.duration_s, 0);
  return {
    km: fmtKm(m, m >= 100000 ? 0 : 1),
    runs: String(sel.length),
    time: fmtDuration(s),
    pace: fmtPace(m > 0 ? (s * 1000) / m : null),
  };
}

export function tilesFor(runs: LeanRun[], tz: string, offsets: PeriodOffsets = {}): PeriodTiles {
  const weekOffset = offsets.week ?? 0;
  const monthOffset = offsets.month ?? 0;
  const yearOffset = offsets.year ?? 0;

  const today = todayLocal(tz);
  const monday = mondayOf(today);
  const ym = today.slice(0, 7);
  const year = +today.slice(0, 4);

  // Each displayed period is a half-open [from, to) interval in UTC ms.
  const weekFrom = localMidnightUtcMs(addDays(monday, 7 * weekOffset), tz);
  const weekTo = localMidnightUtcMs(addDays(monday, 7 * (weekOffset + 1)), tz);

  const displayedMonth = addMonths(ym, monthOffset);
  const nextMonth = addMonths(displayedMonth, 1);
  const monthFrom = localMidnightUtcMs(`${displayedMonth}-01`, tz);
  const monthTo = localMidnightUtcMs(`${nextMonth}-01`, tz);

  const displayedYear = String(year + yearOffset);
  const nextYear = String(year + yearOffset + 1);
  const yearFrom = localMidnightUtcMs(`${displayedYear}-01-01`, tz);
  const yearTo = localMidnightUtcMs(`${nextYear}-01-01`, tz);

  const totalM = runs.reduce((s, r) => s + r.distance_m, 0);
  const totalS = runs.reduce((s, r) => s + r.duration_s, 0);
  return {
    week: tileBounded(runs, weekFrom, weekTo),
    month: tileBounded(runs, monthFrom, monthTo),
    year: tileBounded(runs, yearFrom, yearTo),
    all: {
      km: fmtKm(totalM, 0),
      runs: String(runs.length),
      time: fmtDuration(totalS),
      pace: fmtPace(totalM > 0 ? (totalS * 1000) / totalM : null),
    },
  };
}
