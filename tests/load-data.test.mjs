import test from "node:test";
import assert from "node:assert/strict";
import { loadData } from "../src/data.mjs";

test("the browser loader returns the embedded data", async () => {
  globalThis.window = { __data: { games: [], creators: {} } };
  assert.deepEqual(await loadData(), { games: [], creators: {} });
  delete globalThis.window;
});

test("a document without embedded data fails loudly", async () => {
  globalThis.window = {};
  await assert.rejects(loadData, /Game data is missing/);
  delete globalThis.window;
});
