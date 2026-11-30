import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { versionHtml, preloadScript } from "../scripts/bundle.mjs";

const version = "abc123abc123";
const apply = (html) => versionHtml(html, version);

test("asset urls with a placeholder or an old hash get the current version", () => {
  assert.equal(apply('src="assets/a.webp?v=__V__"'), `src="assets/a.webp?v=${version}"`);
  assert.equal(apply('src="assets/a.webp?v=0123456789ab"'), `src="assets/a.webp?v=${version}"`);
});

test("copy that merely looks like a version is left alone", () => {
  assert.equal(apply("shorthand ?v=0123456789ab in prose"), "shorthand ?v=0123456789ab in prose");
});

test("unversioned asset paths and unrelated urls are untouched", () => {
  assert.equal(apply('src="assets/a.webp"'), 'src="assets/a.webp"');
  assert.equal(apply('href="https://example.com/a?x=1"'), 'href="https://example.com/a?x=1"');
});

test("font preload hrefs gain the version, with or without an existing one", () => {
  assert.equal(apply('href="assets/fonts/x.woff2"'), `href="assets/fonts/x.woff2?v=${version}"`);
  assert.equal(apply('href="assets/fonts/x.woff2?v=0123456789ab"'), `href="assets/fonts/x.woff2?v=${version}"`);
});

const shot = { card: "x" };
const games = [
  { id: "zeta", name: "Zeta", screenshot: shot },
  { id: "ten", name: "10 Rounds", screenshot: shot },
  { id: "two", name: "2 Rounds", screenshot: shot },
  { id: "blank", name: "Blank", screenshot: null }
];

test("the home and backdrop preloads follow the library's first card by name", () => {
  const script = preloadScript({ games }, version);
  assert.match(script, /home\.href = "assets\/two-detail\.webp\?v=abc123abc123"/);
  assert.match(script, /backdrop\.href = `assets\/two-detail\.webp\?v=abc123abc123`/);
  assert.match(script, /assets\/two-400\.webp\?v=abc123abc123 400w, assets\/two-card\.webp\?v=abc123abc123 640w, assets\/two-800\.webp\?v=abc123abc123 800w, assets\/two-1080\.webp\?v=abc123abc123 1080w, assets\/two-detail\.webp\?v=abc123abc123 1200w/);
});

test("deep-link preloads cover exactly the games with a capture", () => {
  assert.match(preloadScript({ games }, version), /",zeta,ten,two,"\.includes/);
});

test("a first card without a capture gets no home or backdrop preload", () => {
  const script = preloadScript({ games: [{ id: "one", name: "1 Round", screenshot: null }, ...games] }, version);
  assert.doesNotMatch(script, /home|backdrop/);
  assert.match(script, /const deepLink/);
});

test("the build refuses invalid data and leaves index.html untouched", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const work = mkdtempSync(join(tmpdir(), "foe-build-"));
  try {
    for (const entry of ["index.html", "styles.css", "css", "src", "scripts", "data", "assets"]) {
      cpSync(join(root, entry), join(work, entry), { recursive: true });
    }
    symlinkSync(join(root, "node_modules"), join(work, "node_modules"));
    const games = join(work, "data", "games.yaml");
    writeFileSync(games, readFileSync(games, "utf8").replace(/^  accent: "#[0-9a-fA-F]{6}"/m, '  accent: "red"'));
    const before = readFileSync(join(work, "index.html"), "utf8");
    const result = spawnSync(process.execPath, ["scripts/build.mjs"], { cwd: work, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /invalid accent/);
    assert.equal(readFileSync(join(work, "index.html"), "utf8"), before);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
