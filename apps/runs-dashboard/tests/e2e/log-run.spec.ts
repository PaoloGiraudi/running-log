import { expect, test, type Page } from "@playwright/test";

/** Weekday of a `YYYY-MM-DD` calendar date (the form's local date field). */
function weekday(date: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

/** Shift a `YYYY-MM-DD` calendar date (UTC arithmetic on the date only). */
function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Open the "Log run" sheet. The click is retried because `page.goto` can
 * resolve while SvelteKit is still hydrating the list page; the server-rendered
 * trigger is present but its click handler is not attached yet.
 */
async function openLogSheet(page: Page) {
  await page.goto("/runs");
  const dialog = page.getByRole("dialog", { name: "Log run" });
  await expect(async () => {
    await page.getByRole("button", { name: "Log run" }).click();
    await expect(dialog).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  // The banner only renders when the *server* is in mock mode. Checking the
  // file in globalSetup is not enough: `reuseExistingServer` can attach to a
  // dev server started without it, and the next step writes a run.
  await expect(dialog.getByText(/Mock data/)).toBeVisible();
  return dialog;
}

test("logs a manual run from the defaults and lands on its detail page", async ({ page }) => {
  const sheet = await openLogSheet(page);

  // Defaults: today's date, the current start time and a generated title.
  await sheet.getByText("Date, time and details", { exact: true }).click();
  const date = sheet.getByLabel("Date");
  const time = sheet.getByLabel("Start time");
  await expect(date).toHaveAttribute("type", "date");
  await expect(date).not.toHaveValue("");
  await expect(time).toHaveAttribute("type", "time");
  await expect(time).toHaveValue(/^\d{2}:\d{2}$/);
  await expect(sheet.getByLabel("Title")).toHaveValue(/^\w+ run$/);

  // The three things a manual run actually needs.
  await sheet.getByLabel("Distance (km)").fill("5");
  await sheet.getByLabel("Duration").fill("30:00");
  await sheet.getByRole("combobox", { name: /^Shoes/ }).click();
  await page.getByRole("option", { name: /Example Daily Trainer/ }).click();

  const title = `${weekday(await date.inputValue())} 5k`;
  await expect(sheet.getByLabel("Title")).toHaveValue(title);

  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/runs\/\d+$/);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.locator(".distance-value")).toHaveText("5.00");
  await expect(page.locator("dl.metrics").getByText("30:00", { exact: true })).toBeVisible();
  await expect(page.locator(".meta")).toContainText("Example Daily Trainer");
  await expect(page.locator(".meta")).toContainText("manual");
});

test("a rejected save keeps the sheet open with the typed values", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByLabel("Distance (km)").fill("5");
  await sheet.getByLabel("Duration").fill("nope");
  await sheet.getByRole("button", { name: "Save" }).click();

  await expect(sheet.getByRole("alert")).toContainText("duration must look like");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Date, time and details" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(sheet.getByLabel("Distance (km)")).toHaveValue("5");
  await expect(sheet.getByLabel("Duration")).toHaveValue("nope");
});

test("edits the logged run's title and keeps it after a reload", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByLabel("Distance (km)").fill("4");
  await sheet.getByLabel("Duration").fill("22:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/runs\/\d+$/);

  const edit = page.getByRole("dialog", { name: "Edit run" });
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(edit).toBeVisible();
  await edit.getByLabel("Title").fill("Treadmill tempo");
  await edit.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Treadmill tempo");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Treadmill tempo");
});

test("corrects a logged run's distance, time and start clock", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByLabel("Distance (km)").fill("5");
  await sheet.getByLabel("Duration").fill("30:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/runs\/\d+$/);

  const edit = page.getByRole("dialog", { name: "Edit run" });
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(edit).toBeVisible();
  // The numbers are editable, and the duration matches the log form's text
  // time entry.
  await edit.getByLabel("Distance (km)").fill("6.2");
  const duration = edit.getByLabel("Duration", { exact: true });
  await expect(duration).toHaveValue("30:00");
  await duration.fill("31:05");
  await edit.getByLabel("Start time").fill("07:45");
  await edit.getByRole("button", { name: "Save" }).click();

  await expect(page.locator(".distance-value")).toHaveText("6.20");
  await expect(page.locator("dl.metrics").getByText("31:05", { exact: true })).toBeVisible();
  await expect(page.locator(".date")).toContainText("07:45");
  await page.reload();
  await expect(page.locator(".distance-value")).toHaveText("6.20");
  await expect(page.locator("dl.metrics").getByText("31:05", { exact: true })).toBeVisible();
});

test("edits a run whose distance has three decimal places", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByLabel("Distance (km)").fill("5.125");
  await sheet.getByLabel("Duration").fill("30:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/runs\/\d+$/);
  await expect(page.locator(".distance-value")).toHaveText("5.13");

  const edit = page.getByRole("dialog", { name: "Edit run" });
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(edit).toBeVisible();
  const distance = edit.getByLabel("Distance (km)");
  await expect(distance).toHaveValue("5.13");
  await edit.getByLabel("Title").fill("Three-decimal run");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Three-decimal run");

  // Entering a three-decimal value also saves without browser step validation.
  await page.getByRole("button", { name: "Edit" }).click();
  await edit.getByLabel("Distance (km)").fill("5.125");
  await edit.getByLabel("Duration").fill("30:01");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".distance-value")).toHaveText("5.13");
  await expect(page.locator("dl.metrics").getByText("30:01", { exact: true })).toBeVisible();
});

test("honours a past date and a custom start time", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByText("Date, time and details", { exact: true }).click();

  const dateInput = sheet.getByLabel("Date");
  const chosen = shiftDate(await dateInput.inputValue(), -1);
  await dateInput.fill(chosen);
  await sheet.getByLabel("Start time").fill("06:15");
  await sheet.getByLabel("Distance (km)").fill("6");
  await sheet.getByLabel("Duration").fill("36:00");

  const title = `${weekday(chosen)} 6k`;
  await expect(sheet.getByLabel("Title")).toHaveValue(title);

  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/runs\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.locator(".date")).toContainText("06:15");
});

test("a cleared date falls back to today instead of blocking the save", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByText("Date, time and details", { exact: true }).click();

  const dateInput = sheet.getByLabel("Date");
  const today = await dateInput.inputValue();
  await dateInput.fill("");
  // Committing the empty field (blur) restores the default.
  await sheet.getByLabel("Duration").click();
  await expect(dateInput).toHaveValue(today);

  await sheet.getByLabel("Distance (km)").fill("2");
  await sheet.getByLabel("Duration").fill("12:00");
  const title = `${weekday(today)} 2k`;
  await expect(sheet.getByLabel("Title")).toHaveValue(title);

  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/runs\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
});

test("double-clicking Save writes exactly one run", async ({ page }) => {
  const sheet = await openLogSheet(page);
  await sheet.getByLabel("Distance (km)").fill("3");
  await sheet.getByLabel("Duration").fill("17:00");
  await sheet.getByLabel("Title").fill("Double submit probe");

  await sheet.getByRole("button", { name: "Save" }).dblclick();
  await page.waitForURL(/\/runs\/\d+$/);

  await page.goto("/runs");
  await expect(page.getByText("Double submit probe", { exact: true })).toHaveCount(1);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("keeps the essentials and Save in view in the bottom sheet", async ({ page }) => {
    const sheet = await openLogSheet(page);

    for (const label of ["Distance (km)", "Duration", "Shoes", "Title"]) {
      await expect(sheet.getByLabel(label)).toBeInViewport();
    }
    await expect(sheet.getByRole("button", { name: "Save" })).toBeInViewport();
  });
});
