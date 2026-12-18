import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-svelte";
import { page, userEvent } from "vite-plus/test/browser";
import PbSheet from "#lib/components/PbSheet.svelte";
import ShoeSheet from "#lib/components/ShoeSheet.svelte";

const formOptions = { maxField: 120, mock: false };

test("ShoeSheet restores the current shoe after cancel and reopen", async () => {
  await render(ShoeSheet, {
    mode: "edit",
    shoe: {
      id: 1,
      brand: "Example",
      model: "Daily Trainer",
      nickname: "daily",
      purchased_on: "2025-01-06",
      retired_on: null,
      is_default: 1,
      notes: "original notes",
    },
    formOptions,
  });

  const trigger = page.getByRole("button", { name: "Edit", exact: true });
  await trigger.click();
  await userEvent.fill(page.getByLabelText("Brand"), "Unsaved brand");
  await userEvent.fill(page.getByLabelText("Notes"), "unsaved notes");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => document.querySelector("[data-drawer-content]")).toBeNull();

  await trigger.click();
  await expect.element(page.getByLabelText("Brand")).toHaveValue("Example");
  await expect.element(page.getByLabelText("Notes")).toHaveValue("original notes");
});

test("PbSheet restores the current PB after cancel and reopen", async () => {
  await render(PbSheet, {
    mode: "edit",
    pb: {
      id: 1,
      distance_m: 5000,
      label: "5k",
      time: "25:00",
      achieved_on: "2025-01-01",
      notes: "original notes",
    },
    formOptions,
  });

  const trigger = page.getByRole("button", { name: "Edit", exact: true });
  await trigger.click();
  await userEvent.fill(page.getByLabelText("Label"), "Unsaved label");
  await userEvent.fill(page.getByLabelText("Time"), "19:59");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => document.querySelector("[data-drawer-content]")).toBeNull();

  await trigger.click();
  await expect.element(page.getByLabelText("Label")).toHaveValue("5k");
  await expect.element(page.getByLabelText("Time")).toHaveValue("25:00");
});
