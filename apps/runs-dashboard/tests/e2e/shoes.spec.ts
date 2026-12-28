import { expect, test, type Page } from "@playwright/test";

async function openAddShoeSheet(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Add shoes" });
  await expect(async () => {
    await page.getByRole("button", { name: "Add shoes" }).click();
    await expect(sheet).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(sheet.getByText(/Mock data/)).toBeVisible();
  return sheet;
}

test("moves the default shoe with the Shoes page checkbox", async ({ page }) => {
  await page.goto("/shoes");
  const active = page.locator(".shoes").first();

  const daily = active.locator("article").filter({ hasText: "Example Daily Trainer" });
  const racer = active.locator("article").filter({ hasText: "Example Race Flat" });
  await expect(daily.getByText("Default", { exact: true })).toBeVisible();
  await expect(racer.getByText("Default", { exact: true })).toHaveCount(0);

  const sheet = page.getByRole("dialog", { name: "Edit shoes" });
  await expect(async () => {
    await racer.getByRole("button", { name: "Edit" }).click();
    await expect(sheet).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  const checkbox = sheet.getByRole("checkbox", { name: /Default shoe for new runs/ });
  await expect(checkbox).not.toBeChecked();
  await checkbox.click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).not.toBeVisible();

  await expect(racer.getByText("Default", { exact: true })).toBeVisible();
  await expect(daily.getByText("Default", { exact: true })).toHaveCount(0);

  // This editor was initialized while Daily Trainer was still the default.
  // Opening it now must read the refreshed props, not its initial local state.
  await daily.getByRole("button", { name: "Edit" }).click();
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole("checkbox", { name: /Default shoe for new runs/ }),
  ).not.toBeChecked();
});

test("resets the add shoe form from its defaults after save and reopen", async ({ page }) => {
  await page.goto("/shoes");
  const sheet = await openAddShoeSheet(page);
  await sheet.getByLabel("Brand").fill("Reopen");
  await sheet.getByLabel("Model").fill("Probe");
  await sheet.getByLabel("Nickname").fill("stale");
  await sheet.getByLabel("Notes").fill("must not reappear");
  await sheet.getByRole("button", { name: "Save" }).click();

  const saved = page.locator(".shoes article").filter({ hasText: "Reopen Probe" });
  await expect(saved).toHaveCount(1);
  await expect(sheet).not.toBeVisible();

  await openAddShoeSheet(page);
  await expect(sheet.getByLabel("Brand")).toHaveValue("");
  await expect(sheet.getByLabel("Model")).toHaveValue("");
  await expect(sheet.getByLabel("Nickname")).toHaveValue("");
  await expect(sheet.getByLabel("Notes")).toHaveValue("");
});

test("uses the account shoe target for inherited pairs and per-shoe overrides", async ({
  page,
}) => {
  await page.goto("/shoes");
  const active = () => page.locator(".shoes").first();
  const daily = () => active().locator("article").filter({ hasText: "Example Daily Trainer" });
  const racer = () => active().locator("article").filter({ hasText: "Example Race Flat" });
  const sheet = page.getByRole("dialog", { name: "Edit shoes" });
  const target = sheet.getByLabel(/Target km/);

  async function openDailyEditor() {
    await expect(async () => {
      await daily().getByRole("button", { name: "Edit" }).click();
      await expect(sheet).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await expect(target).toBeVisible();
  }

  // Playwright's fill() on a number input clears via keyboard Delete, which
  // can miss if the drawer's focus trap moves focus asynchronously. Click the
  // field and edit it with explicit key presses.
  async function setTarget(value: string) {
    await target.click();
    await target.press("ControlOrMeta+a");
    if (value) await target.pressSequentially(value);
    else await target.press("Backspace");
    await expect(target).toHaveValue(value);
  }

  await expect(daily().getByText("of 700 km")).toBeVisible();
  await expect(racer().getByText("of 500 km")).toBeVisible();

  async function saveShoeTarget(km: string) {
    await page.goto("/settings");
    await page.getByLabel("Shoe target (km)").fill(km);
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/"),
      page.getByRole("button", { name: "Save" }).click(),
    ]);
  }

  // Change the account default: inherited pairs follow it, overrides do not.
  await saveShoeTarget("650");
  await page.goto("/shoes");
  await expect(daily().getByText("of 650 km")).toBeVisible();
  await expect(racer().getByText("of 500 km")).toBeVisible();

  try {
    // A per-shoe target overrides the default; clearing it inherits again.
    await openDailyEditor();
    await expect(target).toHaveValue("");
    await setTarget("400");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).not.toBeVisible();
    await expect(daily().getByText("of 400 km")).toBeVisible();

    await openDailyEditor();
    await expect(target).toHaveValue("400");
    await setTarget("");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).not.toBeVisible();
    await expect(daily().getByText("of 650 km")).toBeVisible();
  } finally {
    // Restore the account default for later tests (and retries).
    await saveShoeTarget("700");
  }
});

test("double-clicking Save writes exactly one shoe", async ({ page }) => {
  await page.goto("/shoes");
  const sheet = await openAddShoeSheet(page);
  await sheet.getByLabel("Brand").fill("Duplicate");
  await sheet.getByLabel("Model").fill("Guard");

  await sheet.getByRole("button", { name: "Save" }).dblclick();
  await expect(sheet).not.toBeVisible();
  await page.waitForLoadState("networkidle");

  await expect(page.locator(".shoes article").filter({ hasText: "Duplicate Guard" })).toHaveCount(
    1,
  );
});
