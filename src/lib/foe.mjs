import { readFileSync } from "node:fs";
import { loadDataSync, fromRoot } from "./node.mjs";

export const FEEDBACK_BASE_URL = "https://mchen-feedback.vercel.app";
export const FEEDBACK_STATUSES = ["new", "scoping", "in_progress", "done"];
const MAX_PAGES = 50;

export function loadPublicClisSync() {
  return JSON.parse(readFileSync(fromRoot("data", "public-clis.json"), "utf8"));
}

export function getAppsCatalog() {
  const { games } = loadDataSync();
  const registry = loadPublicClisSync();
  const byId = new Map(registry.clis.map((entry) => [entry.id, entry]));

  return games.map((game) => {
    const cliEntry = byId.get(game.id);
    return {
      id: game.id,
      name: game.name,
      url: game.url,
      repoUrl: game.sourcePrivate ? null : game.sourceUrl,
      sourcePrivate: game.sourcePrivate,
      tagline: game.tagline,
      hasPublicCli: Boolean(cliEntry?.hasPublicCli),
      access: cliEntry?.access ?? "client-only"
    };
  });
}

function formatHelp() {
  return [
    "foe — First or Eighth public read-only CLI",
    "",
    "Usage:",
    "  foe apps [--json]",
    "  foe cli list [--json]",
    "  foe cli help <app>",
    "  foe feedback tickets [--author <name>] [--status <status>] [--stats] [--json]",
    "  foe help"
  ].join("\n") + "\n";
}

function formatAppsText(apps) {
  return apps
    .map((app) => {
      const repo = app.repoUrl ?? "private";
      const cli = app.hasPublicCli ? "yes" : "no";
      return `${app.id} | ${app.name} | public-cli: ${cli}\n  url: ${app.url}\n  repo: ${repo}\n  ${app.tagline}`;
    })
    .join("\n") + "\n";
}

function formatCliListText(clis) {
  return clis
    .map((entry) => {
      const cli = entry.hasPublicCli ? entry.cli : "none";
      return `${entry.id} | ${entry.name} | ${entry.access} | cli: ${cli}\n  ${entry.summary}`;
    })
    .join("\n") + "\n";
}

function formatCliHelpText(entry) {
  const lines = [
    `${entry.name} (${entry.id})`,
    `Access: ${entry.access}`,
    `Summary: ${entry.summary}`
  ];

  if (entry.apiBaseUrl) {
    lines.push(`API Base: ${entry.apiBaseUrl}`);
  }

  if (entry.endpoints?.length) {
    lines.push("", "Public read-only endpoints:");
    for (const ep of entry.endpoints) {
      lines.push(`  ${ep.method} ${ep.path} — ${ep.description}`);
    }
  }

  if (entry.commands?.length) {
    lines.push("", "Commands:");
    for (const cmd of entry.commands) {
      lines.push(`  ${cmd.usage}`);
      lines.push(`    ${cmd.description}`);
    }
  } else {
    lines.push("", "Public CLI: none available.");
  }

  if (entry.examples?.length) {
    lines.push("", "Examples:");
    for (const ex of entry.examples) {
      lines.push(`  ${ex}`);
    }
  }

  return lines.join("\n") + "\n";
}

function parseFeedbackTicketArgs(args) {
  const options = {
    author: null,
    status: null,
    stats: false,
    json: false
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--stats") {
      options.stats = true;
    } else if (arg === "--author") {
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --author");
      }
      options.author = value;
      i += 1;
    } else if (arg.startsWith("--author=")) {
      const value = arg.slice("--author=".length);
      if (!value) throw new Error("Missing value for --author");
      options.author = value;
    } else if (arg === "--status") {
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --status");
      }
      options.status = value;
      i += 1;
    } else if (arg.startsWith("--status=")) {
      const value = arg.slice("--status=".length);
      if (!value) throw new Error("Missing value for --status");
      options.status = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.status) {
    const statuses = options.status.split(",").map((s) => s.trim()).filter(Boolean);
    if (!statuses.length) {
      throw new Error(`Invalid --status value. Expected one of: ${FEEDBACK_STATUSES.join(", ")}`);
    }
    for (const status of statuses) {
      if (!FEEDBACK_STATUSES.includes(status)) {
        throw new Error(`Invalid status "${status}". Expected one of: ${FEEDBACK_STATUSES.join(", ")}`);
      }
    }
    options.status = statuses.join(",");
  }

  return options;
}

export async function fetchFeedbackTickets({ status = null, author = null, baseUrl = FEEDBACK_BASE_URL, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch is not available in this Node runtime");
  }

  const tickets = [];
  let cursor = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL("/api/v1/posts", baseUrl);
    url.searchParams.set("limit", "100");
    if (status) url.searchParams.set("status", status);
    if (cursor) url.searchParams.set("cursor", cursor);

    const response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { accept: "application/json" }
    });

    if (!response.ok) {
      throw new Error(`Feedback API returned HTTP ${response.status}`);
    }

    const payload = await response.json();
    const batch = Array.isArray(payload?.posts) ? payload.posts : [];
    tickets.push(...batch);

    if (!payload?.next_cursor || batch.length === 0) break;
    cursor = payload.next_cursor;
  }

  if (!author) return tickets;
  const target = author.trim().toLowerCase();
  return tickets.filter((ticket) => String(ticket?.author_name ?? "").trim().toLowerCase() === target);
}

export function computeTicketStats(tickets) {
  const byAuthor = new Map();

  for (const ticket of tickets) {
    const rawName = String(ticket?.author_name ?? "").trim() || "unknown";
    const key = rawName.toLowerCase();
    let entry = byAuthor.get(key);
    if (!entry) {
      entry = { author: rawName, count: 0, statuses: {} };
      byAuthor.set(key, entry);
    }
    entry.count += 1;
    const status = String(ticket?.status ?? "unknown");
    entry.statuses[status] = (entry.statuses[status] ?? 0) + 1;
  }

  const authors = [...byAuthor.values()].sort(
    (a, b) => b.count - a.count || a.author.localeCompare(b.author)
  );

  return {
    total: tickets.length,
    authors
  };
}

function formatTicketStatsText(stats) {
  if (!stats.authors.length) {
    return "Total tickets: 0\n";
  }

  const nameWidth = Math.max("Author".length, ...stats.authors.map((a) => a.author.length));
  const lines = [
    `Total tickets: ${stats.total}`,
    "",
    `${"Rank".padEnd(6)}${"Author".padEnd(nameWidth + 2)}Tickets`,
    `${"-".repeat(4).padEnd(6)}${"-".repeat(nameWidth).padEnd(nameWidth + 2)}-------`
  ];

  stats.authors.forEach((entry, index) => {
    lines.push(`${String(index + 1).padEnd(6)}${entry.author.padEnd(nameWidth + 2)}${entry.count}`);
  });

  return lines.join("\n") + "\n";
}

function formatTicketsText(tickets) {
  if (!tickets.length) {
    return "No tickets found.\n";
  }

  return tickets
    .map((ticket) => {
      const author = String(ticket.author_name ?? "unknown").trim() || "unknown";
      return `#${ticket.id} [${ticket.status}] (${ticket.project}) ${ticket.title} — ${author}`;
    })
    .join("\n") + "\n";
}

function parseJsonOnlyFlag(args) {
  let json = false;
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { json };
}

export async function runCli(argv, { fetchImpl = globalThis.fetch, baseUrl = FEEDBACK_BASE_URL } = {}) {
  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "--help" || command === "-h") {
    return { exitCode: 0, stdout: formatHelp(), stderr: "" };
  }

  try {
    if (command === "apps") {
      const { json } = parseJsonOnlyFlag(rest);
      const apps = getAppsCatalog();
      const stdout = json ? `${JSON.stringify(apps, null, 2)}\n` : formatAppsText(apps);
      return { exitCode: 0, stdout, stderr: "" };
    }

    if (command === "cli") {
      const [subcommand, ...subRest] = rest;
      const registry = loadPublicClisSync();

      if (subcommand === "list") {
        const { json } = parseJsonOnlyFlag(subRest);
        const stdout = json ? `${JSON.stringify(registry.clis, null, 2)}\n` : formatCliListText(registry.clis);
        return { exitCode: 0, stdout, stderr: "" };
      }

      if (subcommand === "help") {
        const [appId, ...extra] = subRest;
        if (!appId) {
          return { exitCode: 1, stdout: "", stderr: "Usage: foe cli help <app>\n" };
        }
        if (extra.length) {
          return { exitCode: 1, stdout: "", stderr: `Unexpected argument: ${extra[0]}\n` };
        }
        const entry = registry.clis.find((item) => item.id.toLowerCase() === appId.toLowerCase());
        if (!entry) {
          return { exitCode: 1, stdout: "", stderr: `Unknown app: ${appId}\n` };
        }
        return { exitCode: 0, stdout: formatCliHelpText(entry), stderr: "" };
      }

      return { exitCode: 1, stdout: "", stderr: "Usage: foe cli <list|help> ...\n" };
    }

    if (command === "feedback") {
      const [subcommand, ...subRest] = rest;
      if (subcommand !== "tickets") {
        return { exitCode: 1, stdout: "", stderr: "Usage: foe feedback tickets [--author <name>] [--status <status>] [--stats] [--json]\n" };
      }

      const options = parseFeedbackTicketArgs(subRest);
      const tickets = await fetchFeedbackTickets({
        status: options.status,
        author: options.author,
        baseUrl,
        fetchImpl
      });

      if (options.stats) {
        const stats = computeTicketStats(tickets);
        const stdout = options.json ? `${JSON.stringify(stats, null, 2)}\n` : formatTicketStatsText(stats);
        return { exitCode: 0, stdout, stderr: "" };
      }

      const stdout = options.json
        ? `${JSON.stringify({ total: tickets.length, tickets }, null, 2)}\n`
        : formatTicketsText(tickets);
      return { exitCode: 0, stdout, stderr: "" };
    }

    return { exitCode: 1, stdout: "", stderr: `Unknown command: ${command}\n\n${formatHelp()}` };
  } catch (error) {
    return { exitCode: 1, stdout: "", stderr: `Error: ${error.message}\n` };
  }
}
