import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildData, validateData, SCREENSHOT_CONTRACT } from "../src/lib/data.mjs";
import { parseYaml } from "../src/lib/yaml.mjs";

const raw = (name) => parseYaml(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));

test("the checked-in data validates", () => {
  const data = buildData(raw("creators.yaml"), raw("games.yaml"));
  assert.deepEqual(validateData(data), []);
  assert.equal(new Set(data.games.map((game) => game.id)).size, data.games.length);
});

test("every capture follows the screenshot contract", () => {
  const { games } = buildData(raw("creators.yaml"), raw("games.yaml"));
  for (const game of games) {
    if (!game.screenshot) continue;
    for (const [kind, contract] of Object.entries(SCREENSHOT_CONTRACT)) {
      assert.ok(game.screenshot[kind].endsWith(contract.suffix), `${game.id} ${kind} should end with ${contract.suffix}`);
    }
  }
});

test("duplicate ids and unknown creators are rejected", () => {
  const creators = raw("creators.yaml");
  const games = raw("games.yaml");
  const data = buildData(creators, [...games, games[0]]);
  assert.ok(validateData(data).some((error) => error.startsWith("Duplicate game id")));

  const broken = buildData(creators, [{ ...games[0], creator: "nobody" }]);
  assert.ok(validateData(broken).some((error) => error.includes("unknown creator")));
});

test("buildData defaults the kind and flags private sources", () => {
  const data = buildData({ a: { name: "A", handle: "a", github: "https://github.com/a", color: "#000000" } }, [
    {
      id: "thing",
      name: "Thing",
      genre: "Tools",
      status: "Live",
      creator: "a",
      tagline: "t",
      description: "d",
      added: "2026-01-01",
      accent: "#ffffff",
      url: "https://example.com",
      source: "private"
    }
  ]);
  assert.equal(data.games[0].kind, "game");
  assert.equal(data.games[0].sourcePrivate, true);
  assert.deepEqual(validateData(data), []);
});
