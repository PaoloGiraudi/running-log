import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-svelte";
import { page, userEvent } from "vite-plus/test/browser";
import EditRunSheet from "#lib/components/EditRunSheet.svelte";
import PbSheet from "#lib/components/PbSheet.svelte";
import ShoeSheet from "#lib/components/ShoeSheet.svelte";

const formOptions = { maxField: 120, mock: false, defaultTargetKm: 700 };

const editOptions = {
  shoes: [{ id: 1, label: "Example Daily Trainer", retired: false }],
  tags: [],
  maxTitle: 120,
  maxNotes: 2000,
  maxTags: 8,
  mock: false,
};

test("EditRunSheet accepts a three-decimal distance and defaults to two decimals", async () => {
  await render(EditRunSheet, {
    run: {
      id: 1,
      date: "2025-01-01",
      time: "08:00",
      raw_title: "Run",
      raw_distance_km: "5.13",
      raw_distance_m: 5125,
      raw_duration_s: 1800,
      shoe_id: null,
      notes: null,
      is_race: false,
      tags: [],
    },
    edit: editOptions,
  });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const distance = page.getByLabelText("Distance (km)");
  await expect.element(distance).toHaveValue("5.13");
  await userEvent.fill(distance, "5.125");
  expect((distance.element() as HTMLInputElement).validity.valid).toBe(true);
});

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
      target_km: null,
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
