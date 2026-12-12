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

const PANCAKE_RESOURCES = [
  "leagues", "league", "seasons", "teams", "players", "free-agents", "rosters", "standings",
  "matchups", "scores", "schedule", "player-stats", "projections", "drafts", "draft-results",
  "picks", "trades", "trade-assets", "transactions", "player-games", "nba-games",
  "player-season-totals", "player-windows", "weekly-standings", "weeks", "league-history",
  "playoff-bracket", "playoff-seeds", "season-settings", "dynasty-rankings",
  "dynasty-pick-values", "pick-values", "draft-order", "draft-swaps", "trade-terms",
  "rookie-prospects"
];

test("data/public-clis.json describes the Pancake public CLI and API exactly", async () => {
  const registry = loadPublicClisSync();
  const pancake = registry.clis.find((entry) => entry.id === "pancake");
  assert.ok(pancake);
  assert.equal(pancake.access, "public-read-only");
  assert.equal(pancake.cli, "pancake");
  assert.equal(pancake.apiBaseUrl, "https://ceeytbfmwsnzalxlkalc.supabase.co/functions/v1/api");
  assert.ok(pancake.summary.includes("Anonymous read-only"));
  assert.ok(/lineups/i.test(pancake.summary));
  assert.ok(pancake.summary.includes("waiver claims"));
  assert.ok(pancake.summary.includes("pending or unexecuted trades"));
  assert.ok(pancake.summary.includes("budget-transfer amounts"));
  assert.ok(pancake.summary.includes("Completed auction sale prices are public"));

  assert.equal(PANCAKE_RESOURCES.length, 36);
  for (const resource of PANCAKE_RESOURCES) {
    const command = pancake.commands.find((cmd) => cmd.usage.startsWith(`pancake ${resource} `));
    assert.ok(command, `Missing pancake ${resource} command`);
    if (resource === "leagues") {
      assert.equal(command.usage, "pancake leagues [--query <text>] [--limit <n>] [--cursor <cursor>] [--sort <field>] [--direction <asc|desc>] [--json|--text]");
    } else if (resource === "rosters") {
      assert.ok(command.usage.startsWith("pancake rosters --league <league-id> --team <team-id> "));
      assert.ok(!command.usage.includes("[--team"));
    } else {
      assert.ok(command.usage.startsWith(`pancake ${resource} --league <league-id> `), `pancake ${resource} must require --league`);
      assert.ok(!command.usage.includes("[--league"));
    }
  }

  const rosters = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake rosters "));
  assert.ok(rosters.usage.includes("--league <league-id> --team <team-id>"));

  const describe = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake describe"));
  assert.equal(describe.usage, "pancake describe [resource]");
  const explain = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake explain "));
  assert.equal(explain.usage, "pancake explain <resource|resource.field>");

  for (const resource of PANCAKE_RESOURCES) {
    const endpoint = pancake.endpoints.find((ep) => ep.path === `/public/v2/${resource}`);
    assert.ok(endpoint, `Missing /public/v2/${resource} endpoint`);
    assert.equal(endpoint.method, "GET");
    assert.ok(endpoint.description.length > 0);
  }
  assert.equal(pancake.endpoints.filter((ep) => ep.path === "/public/web").length, 1);
  assert.equal(pancake.endpoints.filter((ep) => ep.path === "/public/web/<resource>").length, 1);
  assert.equal(new Set(pancake.endpoints.map((ep) => ep.path)).size, pancake.endpoints.length);
  assert.equal(pancake.endpoints.length, 38);

  for (const resource of PANCAKE_RESOURCES) {
    const endpoint = pancake.endpoints.find((ep) => ep.path === `/public/v2/${resource}`);
    if (resource === "leagues") {
      assert.ok(endpoint.description.includes("Query parameters: query, "));
      assert.ok(!endpoint.description.includes("league (required)"));
    } else {
      assert.ok(endpoint.description.includes("Query parameters: league (required), "), `/public/v2/${resource} must list league as required`);
    }
  }
  assert.ok(pancake.endpoints.find((ep) => ep.path === "/public/v2/rosters").description.includes("Query parameters: league (required), team (required), "));
  const webResource = pancake.endpoints.find((ep) => ep.path === "/public/web/<resource>");
  assert.ok(webResource.description.includes("league is required except for leagues"));

  const tradeTerms = pancake.endpoints.find((ep) => ep.path === "/public/v2/trade-terms");
  assert.ok(!/faab/i.test(JSON.stringify(tradeTerms)), "trade-terms must not mention FAAB amounts");
  assert.ok(tradeTerms.description.includes("sort (id, leagueId, tradeId, seasonYear, completedAt, fromTeamId, fromTeamName, toTeamId, toTeamName, side, kind, playerId, playerName, pickId, pickSeasonYear, pickRound, toIR, toTaxi)"));
  const tradeTermsCommand = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake trade-terms "));
  assert.ok(!/faab/i.test(JSON.stringify(tradeTermsCommand)));

  const nbaGames = pancake.endpoints.find((ep) => ep.path === "/public/v2/nba-games");
  assert.ok(nbaGames.description.includes("date filter must be a real calendar date"));
  const nbaGamesCommand = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake nba-games "));
  assert.ok(nbaGamesCommand.usage.includes("[--date <yyyy-mm-dd>]"));

  const playerGames = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake player-games "));
  assert.ok(playerGames.usage.startsWith("pancake player-games --league <league-id> (--player <player-id> | --week <week>) "));
  assert.ok(!playerGames.usage.includes("[--player"));
  assert.ok(!playerGames.usage.includes("[--week"));
  const playerGamesEndpoint = pancake.endpoints.find((ep) => ep.path === "/public/v2/player-games");
  assert.ok(playerGamesEndpoint.description.includes("requires player or week"));
  assert.ok(playerGamesEndpoint.description.includes("Query parameters: league (required), player or week (required), season, query, "));
  assert.ok(pancake.endpoints.find((ep) => ep.path === "/public/web/<resource>").description.includes("player-games requires player or week"));
  assert.ok(pancake.examples.some((example) => example.startsWith("pancake player-games ") && example.includes("--player <player-id>")));
  assert.ok(pancake.examples.some((example) => example.startsWith("pancake player-games ") && example.includes("--week ")));

  for (const resource of ["trade-assets", "trade-terms"]) {
    const endpoint = pancake.endpoints.find((ep) => ep.path === `/public/v2/${resource}`);
    assert.ok(endpoint.description.includes("players, picks, and budget transfers"), `${resource} must name players, picks, and budget transfers`);
    assert.ok(endpoint.description.includes("budget amounts stay private"), `${resource} must state budget amounts stay private`);
  }
  const commonOptions = pancake.commands.find((cmd) => cmd.usage.startsWith("pancake <resource>"));
  assert.ok(commonOptions.description.includes("--help prints the same JSON as pancake describe"));

  assert.ok(pancake.examples.length >= 10);
  assert.ok(pancake.examples.some((example) => example.includes("--team <team-id>")));
  assert.ok(pancake.examples.some((example) => example.includes("--days 7")));
  assert.ok(pancake.examples.some((example) => example.includes("explain trades.completedAt")));
  const uuid = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
  for (const example of pancake.examples) {
    assert.ok(!uuid.test(example), `Example contains a real id: ${example}`);
  }

  const helpRes = await runCli(["cli", "help", "pancake"]);
  assert.equal(helpRes.exitCode, 0);
  assert.ok(helpRes.stdout.includes(`API Base: ${pancake.apiBaseUrl}`));
  for (const resource of PANCAKE_RESOURCES) {
    assert.ok(helpRes.stdout.includes(`GET /public/v2/${resource} `), `help missing /public/v2/${resource}`);
    assert.ok(helpRes.stdout.includes(`pancake ${resource} `), `help missing pancake ${resource}`);
  }
  assert.ok(helpRes.stdout.includes("GET /public/web —"));
  assert.ok(helpRes.stdout.includes("GET /public/web/<resource> —"));
  assert.ok(helpRes.stdout.includes("pancake describe [resource]"));
  assert.ok(helpRes.stdout.includes("pancake explain <resource|resource.field>"));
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
