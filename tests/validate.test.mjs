import test from "node:test";
import assert from "node:assert/strict";
import { buildData, validateData } from "../src/lib/data.mjs";

const creators = { a: { name: "A", handle: "a", github: "https://github.com/a", color: "#000000" } };
const screenshot = {
  card: "assets/x-card.webp",
  wide: "assets/x-800.webp",
  large: "assets/x-1080.webp",
  detail: "assets/x-detail.webp",
  fallback: "assets/x.png"
};
const game = (overrides = {}) => ({
  id: "x",
  name: "X",
  kind: "game",
  status: "Live",
  genre: "Tools",
  creator: "a",
  tagline: "t",
  description: "d",
  added: "2026-01-01",
  accent: "#ffffff",
  url: "https://example.com",
  source: "https://github.com/a/x",
  screenshot,
  ...overrides
});
const errorsFor = (overrides) => validateData(buildData(creators, [game(overrides)]));

test("a complete live game validates", () => {
  assert.deepEqual(errorsFor({}), []);
});

// Intent: the builders list shows a tester by first name and ticket count, with no GitHub profile.
test("a tester needs a whole ticket count instead of a GitHub profile", () => {
  const errorsWith = (tickets) => validateData(buildData({ kyle: { name: "Kyle", color: "#9b5de5", tickets } }, []));
  assert.deepEqual(errorsWith(23), []);
  assert.deepEqual(errorsWith("lots"), ['Creator kyle has an invalid ticket count: lots']);
  assert.deepEqual(errorsWith(undefined), ["Creator kyle is missing a handle", "Creator kyle has an invalid GitHub URL: undefined"]);
});

test("captures are derived from the id unless disabled", () => {
  const derived = buildData(creators, [game({ id: "thing", screenshot: undefined })]).games[0];
  assert.deepEqual(derived.screenshot, {
    compact: "assets/thing-400.webp",
    card: "assets/thing-card.webp",
    wide: "assets/thing-800.webp",
    large: "assets/thing-1080.webp",
    detail: "assets/thing-detail.webp",
    fallback: "assets/thing.png"
  });
  const disabled = buildData(creators, [game({ screenshot: false })]).games[0];
  assert.equal(disabled.screenshot, null);
});

test("a live game needs a capture, and a captured date needs one too", () => {
  assert.ok(errorsFor({ screenshot: false }).some((e) => e.includes("Live but has no screenshot")));
  assert.ok(errorsFor({ screenshot: false, status: "WIP", captured: "2026-02-02" }).some((e) => e.includes("captured date but no screenshot")));
});

test("dates must be real calendar dates", () => {
  assert.ok(errorsFor({ added: "2026-02-30" }).some((e) => e.includes("invalid added date")));
  assert.ok(errorsFor({ added: "01/01/2026" }).some((e) => e.includes("invalid added date")));
  assert.deepEqual(errorsFor({ added: "2024-02-29" }), []);
});

test("accents must be hex colours", () => {
  assert.ok(errorsFor({ accent: "red" }).some((e) => e.includes("invalid accent")));
  assert.ok(errorsFor({ accent: "#ff3d7f" }).length === 0);
});

test("sources are github urls or the private marker", () => {
  assert.ok(errorsFor({ source: "https://example.com/x" }).some((e) => e.includes("invalid source")));
  assert.deepEqual(errorsFor({ source: "private" }), []);
});

test("ids are lowercase slugs and genres come from the known list", () => {
  assert.ok(errorsFor({ id: "Bad Id" }).some((e) => e.includes("lowercase letters")));
  assert.ok(errorsFor({ genre: "Puzzle" }).some((e) => e.includes("unknown genre")));
});

test("pinned is a boolean that defaults to false", () => {
  assert.equal(buildData(creators, [game({})]).games[0].pinned, false);
  assert.equal(buildData(creators, [game({ pinned: true })]).games[0].pinned, true);
  assert.deepEqual(errorsFor({ pinned: true }), []);
  assert.deepEqual(errorsFor({ pinned: "yes" }), ['X pinned must be true or false: got "yes"']);
});
