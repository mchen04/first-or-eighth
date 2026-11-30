import test from "node:test";
import assert from "node:assert/strict";
import { planChunks } from "../src/chunk.mjs";

test("a short list fits entirely in the first pass", () => {
  assert.deepEqual(planChunks(13, 24, 120), { head: 13, chunks: [] });
});

test("a list exactly the size of the first pass needs no chunks", () => {
  assert.deepEqual(planChunks(24, 24, 120), { head: 24, chunks: [] });
});

test("an empty list plans no work", () => {
  assert.deepEqual(planChunks(0, 24, 120), { head: 0, chunks: [] });
});

test("a long list is covered exactly once, contiguously, in bounded chunks", () => {
  const plan = planChunks(1001, 24, 120);
  assert.equal(plan.head, 24);
  let next = plan.head;
  for (const [start, end] of plan.chunks) {
    assert.equal(start, next);
    assert.ok(end > start);
    assert.ok(end - start <= 120);
    next = end;
  }
  assert.equal(next, 1001);
  assert.equal(plan.chunks.reduce((sum, [start, end]) => sum + (end - start), 0), 1001 - plan.head);
});
