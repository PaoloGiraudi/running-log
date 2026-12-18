import { expect, test, type Page } from "@playwright/test";

async function openAddPbSheet(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Record a PB" });
  await expect(async () => {
    await page.getByRole("button", { name: "Record a PB" }).click();
    await expect(sheet).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(sheet.getByText(/Mock data/)).toBeVisible();
  return sheet;
}

test("resets the add PB form from its defaults after save and reopen", async ({ page }) => {
  await page.goto("/pbs");
  const sheet = await openAddPbSheet(page);
  await sheet.getByLabel("Distance (m)").fill("4789");
  await sheet.getByLabel("Label").fill("Reopen PB");
  await sheet.getByLabel("Time").fill("20:01");
  await sheet.getByLabel("Notes").fill("must not reappear");
  await sheet.getByRole("button", { name: "Save" }).click();

  const saved = page.locator(".history .group").filter({ hasText: "Reopen PB" });
  await expect(saved).toHaveCount(1);
  await expect(sheet).not.toBeVisible();

  await openAddPbSheet(page);
  await expect(sheet.getByLabel("Distance (m)")).toHaveValue("5000");
  await expect(sheet.getByLabel("Label")).toHaveValue("5k");
  await expect(sheet.getByLabel("Time")).toHaveValue("");
  await expect(sheet.getByLabel("Notes")).toHaveValue("");
});

test("double-clicking Save writes exactly one PB", async ({ page }) => {
  await page.goto("/pbs");
  const sheet = await openAddPbSheet(page);
  await sheet.getByLabel("Distance (m)").fill("4763");
  await sheet.getByLabel("Label").fill("Double submit PB");
  await sheet.getByLabel("Time").fill("20:02");

  await sheet.getByRole("button", { name: "Save" }).dblclick();
  await expect(sheet).not.toBeVisible();
  await page.waitForLoadState("networkidle");

  const saved = page.locator(".history .group").filter({ hasText: "Double submit PB" });
  await expect(saved).toHaveCount(1);
  await expect(saved.locator("tbody tr")).toHaveCount(1);
});
