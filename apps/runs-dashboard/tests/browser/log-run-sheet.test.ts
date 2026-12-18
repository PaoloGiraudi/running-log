// The "Log run" sheet: the form a human actually faces when logging a
// treadmill/gym run. The server action's write and the failure round trip are
// covered end to end in `tests/e2e`; these tests own the defaults and the
// client-side behaviour with no server round trip (auto title, disclosure).

import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-svelte";
import { page, userEvent } from "vite-plus/test/browser";
import LogRunSheet from "#lib/components/LogRunSheet.svelte";
import { weekdayName } from "#lib/title.js";
import { todayLocal } from "#lib/tz.js";

const TZ = "Europe/Berlin";

const log = {
  shoes: [
    { id: 1, label: "Example Daily Trainer", retired: false },
    { id: 2, label: "Sample Retired Pair", retired: true },
  ],
  tags: ["treadmill"],
  maxTitle: 120,
  maxNotes: 2000,
  maxTags: 8,
  tz: TZ,
  mock: false,
};

async function openSheet(): Promise<void> {
  await render(LogRunSheet, { log, error: null });
  await page.getByRole("button", { name: "Log run" }).click();
  await expect.element(page.getByRole("heading", { name: "Log run" })).toBeVisible();
}

const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`form.sheet-form [name="${name}"]`);

test("opens with the current local date/time and a weekday title", async () => {
  await openSheet();

  const today = todayLocal(TZ);
  expect(field("date")?.type).toBe("date");
  expect(field("date")?.value).toBe(today);
  expect(field("time")?.type).toBe("time");
  expect(field("time")?.value).toMatch(/^\d{2}:\d{2}$/);
  expect(field("title")?.value).toBe(`${weekdayName(today)} run`);
  // Optional machinery stays out of the way until asked for.
  expect(
    document.querySelector(".more [data-collapsible-trigger]")?.getAttribute("aria-expanded"),
  ).toBe("false");
});

test("the auto title tracks distance until the title is edited", async () => {
  await openSheet();
  const today = todayLocal(TZ);
  const day = weekdayName(today);

  await userEvent.fill(page.getByLabelText("Distance (km)"), "7.2");
  await expect.element(page.getByLabelText("Title")).toHaveValue(`${day} 7.2k`);

  await userEvent.fill(page.getByLabelText("Title"), "Treadmill tempo");
  await userEvent.fill(page.getByLabelText("Distance (km)"), "8");
  await expect.element(page.getByLabelText("Title")).toHaveValue("Treadmill tempo");

  // Clearing hands the field back to the generated name.
  await userEvent.fill(page.getByLabelText("Title"), "");
  await expect.element(page.getByLabelText("Title")).toHaveValue(`${day} 8k`);
});

test("accepts a locale decimal comma in the distance", async () => {
  await openSheet();
  const day = weekdayName(todayLocal(TZ));
  await userEvent.fill(page.getByLabelText("Distance (km)"), "7,2");
  await expect.element(page.getByLabelText("Title")).toHaveValue(`${day} 7.2k`);
});

test("the disclosure reveals date, time, tags, notes and splits", async () => {
  await openSheet();

  await page.getByText("Date, time and details", { exact: true }).click();
  await expect.element(page.getByLabelText("Date")).toBeVisible();
  await expect.element(page.getByLabelText("Start time")).toBeVisible();
  await expect.element(page.getByLabelText("New tags")).toBeVisible();
  await expect.element(page.getByLabelText("Notes")).toBeVisible();
  await expect.element(page.getByLabelText("Splits")).toBeVisible();
  await expect.element(page.getByRole("checkbox", { name: "Race" })).toBeVisible();
});

test("a cleared date falls back to today instead of blocking the submit", async () => {
  await openSheet();
  await page.getByText("Date, time and details", { exact: true }).click();
  const date = page.getByLabelText("Date");
  await userEvent.fill(date, "");
  await userEvent.click(page.getByLabelText("Duration"));
  await expect.element(date).toHaveValue(todayLocal(TZ));
});
