import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-svelte";
import { page } from "vite-plus/test/browser";
import SheetHarness from "./fixtures/SheetHarness.svelte";

test("programmatic close runs the Sheet close callback", async () => {
  await render(SheetHarness);
  await page.getByRole("button", { name: "Open test sheet" }).click();
  await page.getByRole("button", { name: "Programmatic close" }).click();

  await expect.element(page.getByText("Close count: 1", { exact: true })).toBeVisible();
});
