// Ingest shoe assignment is deliberately simple: the shoe marked default on
// the dashboard's Shoes page, or no shoe.

import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultShoeId } from "../src/worker.js";

function dbWith(row) {
  return {
    prepare(sql) {
      assert.match(sql, /FROM shoes WHERE is_default = 1/);
      return { first: async () => row };
    },
  };
}

void test("uses the shoe marked default in D1", async () => {
  assert.equal(await defaultShoeId(dbWith({ id: 2 })), 2);
});

void test("a deployment without a default shoe stores no shoe", async () => {
  assert.equal(await defaultShoeId(dbWith(null)), null);
});
