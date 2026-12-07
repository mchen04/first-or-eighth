import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadDataSync } from "../src/lib/node.mjs";
import { loadPublicClisSync, runCli, computeTicketStats } from "../src/lib/foe.mjs";

const binPath = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "foe.mjs");
const VALID_ACCESS = new Set(["public-read-only", "client-only", "private-auth"]);

test("data/public-clis.json covers first-or-eighth and every catalog app", () => {
  const { games } = loadDataSync();
  const registry = loadPublicClisSync();
  assert.equal(registry.schemaVersion, 1);
  assert.ok(Array.isArray(registry.clis));

  const ids = new Set(registry.clis.map((entry) => entry.id));
  assert.equal(ids.size, registry.clis.length);
  assert.ok(ids.has("first-or-eighth"));
  for (const game of games) {
    assert.ok(ids.has(game.id), `Missing ${game.id} in data/public-clis.json`);
  }
  for (const entry of registry.clis) {
    assert.ok(VALID_ACCESS.has(entry.access), `Invalid access for ${entry.id}: ${entry.access}`);
    assert.equal(typeof entry.hasPublicCli, "boolean");
  }
});

test("foe apps lists all catalog apps in text and json", async () => {
  const { games } = loadDataSync();
  const textRes = await runCli(["apps"]);
  assert.equal(textRes.exitCode, 0);
  assert.equal(textRes.stderr, "");
  assert.ok(textRes.stdout.includes("feedback | Feedback | public-cli: yes"));
  assert.ok(textRes.stdout.includes("repo: private"));
  assert.ok(textRes.stdout.includes("loldle | LoLdle | public-cli: no"));

  const jsonRes = await runCli(["apps", "--json"]);
  assert.equal(jsonRes.exitCode, 0);
  const parsed = JSON.parse(jsonRes.stdout);
  assert.equal(parsed.length, games.length);

  const feedback = parsed.find((app) => app.id === "feedback");
  assert.equal(feedback.hasPublicCli, true);
  assert.equal(feedback.repoUrl, null);
  assert.equal(feedback.sourcePrivate, true);
  assert.equal(feedback.url, "https://mchen-feedback.vercel.app/");

  const felt = parsed.find((app) => app.id === "felt");
  assert.equal(felt.hasPublicCli, false);
  assert.equal(felt.repoUrl, "https://github.com/mchen04/felt-poker");
  assert.ok(felt.tagline.length > 0);
});

test("foe cli list prints every entry from data/public-clis.json", async () => {
  const registry = loadPublicClisSync();
  const textRes = await runCli(["cli", "list"]);
  assert.equal(textRes.exitCode, 0);
  assert.ok(textRes.stdout.includes("first-or-eighth | First or Eighth | public-read-only | cli: foe"));
  assert.ok(textRes.stdout.includes("feedback | Feedback | public-read-only | cli: foe feedback"));

  const jsonRes = await runCli(["cli", "list", "--json"]);
  assert.equal(jsonRes.exitCode, 0);
  const parsed = JSON.parse(jsonRes.stdout);
  assert.equal(parsed.length, registry.clis.length);
});

test("foe cli help prints usage for known apps and fails on unknown apps", async () => {
  const fbRes = await runCli(["cli", "help", "feedback"]);
  assert.equal(fbRes.exitCode, 0);
  assert.ok(fbRes.stdout.includes("https://mchen-feedback.vercel.app"));
  assert.ok(fbRes.stdout.includes("GET /api/v1/posts"));
  assert.ok(fbRes.stdout.includes("foe feedback tickets"));

  const clientOnlyRes = await runCli(["cli", "help", "loldle"]);
  assert.equal(clientOnlyRes.exitCode, 0);
  assert.ok(clientOnlyRes.stdout.includes("Access: client-only"));
  assert.ok(clientOnlyRes.stdout.includes("Public CLI: none available."));

  const unknownRes = await runCli(["cli", "help", "does-not-exist"]);
  assert.equal(unknownRes.exitCode, 1);
  assert.ok(unknownRes.stderr.includes("Unknown app: does-not-exist"));

  const missingRes = await runCli(["cli", "help"]);
  assert.equal(missingRes.exitCode, 1);
  assert.ok(missingRes.stderr.includes("Usage: foe cli help <app>"));
});

test("foe feedback tickets paginates, enforces unauthenticated GET, filters, and computes stats", async () => {
  const calls = [];
  const pages = [
    {
      posts: [
        { id: 1, project: "feedback", title: "First", status: "done", author_name: "Panda" },
        { id: 2, project: "felt", title: "Second", status: "new", author_name: "tianna" }
      ],
      next_cursor: "cursor-2"
    },
    {
      posts: [
        { id: 3, project: "feedback", title: "Third", status: "done", author_name: "panda" },
        { id: 4, project: "pancake", title: "Fourth", status: "in_progress", author_name: "Kyle" }
      ],
      next_cursor: null
    }
  ];

  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const parsedUrl = new URL(url);
    const pageIndex = parsedUrl.searchParams.get("cursor") === "cursor-2" ? 1 : 0;
    return {
      ok: true,
      status: 200,
      async json() {
        return pages[pageIndex];
      }
    };
  };

  const statsRes = await runCli(["feedback", "tickets", "--stats", "--json"], { fetchImpl });
  assert.equal(statsRes.exitCode, 0);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.init.method, "GET");
    const headerKeys = Object.keys(call.init.headers ?? {}).map((k) => k.toLowerCase());
    assert.ok(!headerKeys.includes("authorization"));
    assert.ok(!headerKeys.includes("cookie"));
  }

  const stats = JSON.parse(statsRes.stdout);
  assert.equal(stats.total, 4);
  assert.deepEqual(
    stats.authors.map((a) => [a.author, a.count]),
    [
      ["Panda", 2],
      ["Kyle", 1],
      ["tianna", 1]
    ]
  );

  const statsTextRes = await runCli(["feedback", "tickets", "--stats"], { fetchImpl });
  assert.equal(statsTextRes.exitCode, 0);
  assert.ok(statsTextRes.stdout.includes("Total tickets: 4"));
  assert.ok(statsTextRes.stdout.includes("Panda"));

  const filteredRes = await runCli(["feedback", "tickets", "--author", "PANDA", "--status", "done", "--json"], {
    fetchImpl
  });
  assert.equal(filteredRes.exitCode, 0);
  const filtered = JSON.parse(filteredRes.stdout);
  assert.equal(filtered.total, 2);
  assert.ok(calls.at(-1).url.includes("status=done"));

  const badStatusRes = await runCli(["feedback", "tickets", "--status", "bogus"], { fetchImpl });
  assert.equal(badStatusRes.exitCode, 1);
  assert.ok(badStatusRes.stderr.includes('Invalid status "bogus"'));
});

test("computeTicketStats handles empty list and unknown authors", () => {
  assert.deepEqual(computeTicketStats([]), { total: 0, authors: [] });
  const res = computeTicketStats([{ id: 1, status: "new", author_name: "" }]);
  assert.equal(res.total, 1);
  assert.equal(res.authors[0].author, "unknown");
  assert.equal(res.authors[0].count, 1);
});

test("bin/foe.mjs executes as a standalone CLI", () => {
  const out = execFileSync(process.execPath, [binPath, "apps", "--json"], { encoding: "utf8" });
  const parsed = JSON.parse(out);
  assert.ok(Array.isArray(parsed));
  assert.ok(parsed.some((app) => app.id === "feedback" && app.hasPublicCli === true));
});
