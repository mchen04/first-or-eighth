import test from "node:test";
import assert from "node:assert/strict";
import { embeddedBundle, embeddedData, embeddedCss, START, END, DATA_START, DATA_END, CSS_START, CSS_END } from "../scripts/bundle.mjs";

const doc = (start, end, body) => `<html>${start}\n${body}\n${end}</html>`;

test("each block extractor returns the trimmed payload between its markers", () => {
  assert.equal(embeddedBundle(doc(START, END, "  bundle code  ")), "bundle code");
  assert.equal(embeddedData(doc(DATA_START, DATA_END, "  data  ")), "data");
  assert.equal(embeddedCss(doc(CSS_START, CSS_END, "  css  ")), "css");
});

test("missing or reversed markers yield null, never a partial slice", () => {
  assert.equal(embeddedBundle("<html></html>"), null);
  assert.equal(embeddedData(`<html>${DATA_END}${DATA_START}</html>`), null);
  assert.equal(embeddedCss(`<html>${CSS_START}</html>`), null);
});

test("markers do not bleed into each other", () => {
  const html = doc(CSS_START, CSS_END, "a") + doc(DATA_START, DATA_END, "b") + doc(START, END, "c");
  assert.equal(embeddedCss(html), "a");
  assert.equal(embeddedData(html), "b");
  assert.equal(embeddedBundle(html), "c");
});
