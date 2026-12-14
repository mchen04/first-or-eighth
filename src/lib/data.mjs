// Pure data layer: turns the raw parsed YAML (data/creators.yaml,
// data/games.yaml) into the normalized shapes the app and the checks consume,
// and validates them. No I/O here, so the browser loader and the Node scripts
// share exactly the same normalization and rules.

const SCREENSHOT_CONTRACT = {
  compact: { suffix: "-400.webp", format: "webp", width: 400, height: 250 },
  card: { suffix: "-card.webp", format: "webp", width: 640, height: 400 },
  wide: { suffix: "-800.webp", format: "webp", width: 800, height: 500 },
  large: { suffix: "-1080.webp", format: "webp", width: 1080, height: 675 },
  detail: { suffix: "-detail.webp", format: "webp", width: 1200, height: 750 },
  fallback: { suffix: ".png", format: "png", width: 1440, height: 900 }
};

const STATUSES = ["Live", "WIP"];
const KINDS = ["game", "tool"];
const GENRES = ["Party", "Sports", "Cards & Casino", "Guessing", "Tools"];
const PRIVATE_SOURCE = "private";

export { SCREENSHOT_CONTRACT, STATUSES, KINDS, GENRES, PRIVATE_SOURCE };

export function buildData(rawCreators, rawGames) {
  if (rawCreators != null && (typeof rawCreators !== "object" || Array.isArray(rawCreators))) {
    throw new Error("data/creators.yaml must be a mapping of creator id to fields");
  }
  if (rawGames != null && !Array.isArray(rawGames)) {
    throw new Error('data/games.yaml must be a list of game blocks (each starting with "- id:")');
  }
  return {
    creators: normalizeCreators(rawCreators),
    games: normalizeGames(rawGames)
  };
}

function normalizeCreators(raw) {
  const creators = {};
  for (const [id, value] of Object.entries(raw ?? {})) {
    creators[id] = {
      id,
      name: text(value?.name),
      handle: text(value?.handle),
      githubUrl: value?.github,
      color: value?.color,
      bio: text(value?.bio),
      tickets: value?.tickets
    };
  }
  return creators;
}

function normalizeGames(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list.map((game) => {
    const editorsValue = game?.editors;
    const added = text(game?.added);
    const normalized = {
      id: game?.id,
      name: text(game?.name),
      kind: text(game?.kind) ?? "game",
      pinned: game?.pinned === true,
      status: game?.status,
      url: game?.url ?? "",
      sourceUrl: game?.source,
      sourcePrivate: game?.source === PRIVATE_SOURCE,
      creator: game?.creator,
      editors: Array.isArray(editorsValue) ? editorsValue.map(String) : [],
      genre: text(game?.genre),
      added,
      year: added ? added.slice(0, 4) : undefined,
      captured: text(game?.captured),
      accent: game?.accent,
      tagline: text(game?.tagline),
      description: text(game?.description),
      screenshot: screenshotFor(game)
    };
    // Surface a hand-edit that wrote editors as something other than a list, so
    // validation can report it instead of the app silently treating it as none.
    if (game?.pinned != null && typeof game.pinned !== "boolean") {
      normalized.pinnedInvalid = game.pinned;
    }
    if (editorsValue != null && !Array.isArray(editorsValue)) {
      normalized.editorsInvalid = editorsValue;
    }
    return normalized;
  });
}

// Numbers/booleans from YAML (e.g. `name: 2048`) are coerced to text so they
// behave like every other string downstream (sorting, rendering) instead of
// crashing. null/undefined are preserved, and a flow sequence/mapping written
// where text was expected (an array/object) becomes undefined so validation
// flags the field as missing rather than stringifying it to garbage.
function text(value) {
  if (value == null || typeof value === "object") return undefined;
  return String(value);
}

function screenshotFor(game) {
  const flag = game?.screenshot;
  const disabled = flag === false || (typeof flag === "string" && ["false", "no", "off"].includes(flag.trim().toLowerCase()));
  // Only derive asset paths from a well-formed id, so a malformed id can never
  // become a stray srcset URL (validation also rejects it).
  if (disabled || typeof game?.id !== "string" || !/^[a-z0-9-]+$/.test(game.id)) return null;
  const base = `assets/${game.id}`;
  return Object.fromEntries(
    Object.entries(SCREENSHOT_CONTRACT).map(([kind, contract]) => [kind, `${base}${contract.suffix}`])
  );
}

// Returns an array of human-readable error strings; empty means valid.
export function validateData({ creators, games }) {
  const errors = [];
  const creatorIds = new Set(Object.keys(creators));

  for (const [id, creator] of Object.entries(creators)) {
    if (!creator.name) errors.push(`Creator ${id} is missing a name`);
    if (creator.tickets != null) {
      if (!Number.isInteger(creator.tickets) || creator.tickets < 0) errors.push(`Creator ${id} has an invalid ticket count: ${show(creator.tickets)}`);
    } else {
      if (!creator.handle) errors.push(`Creator ${id} is missing a handle`);
      if (!isUrl(creator.githubUrl)) errors.push(`Creator ${id} has an invalid GitHub URL: ${creator.githubUrl}`);
    }
    if (!isHexColor(creator.color)) errors.push(`Creator ${id} has an invalid color: ${creator.color}`);
  }

  const seenIds = new Set();
  for (const game of games) {
    const label = game.name || game.id || "(unnamed game)";
    if (game.id != null && typeof game.id !== "string") errors.push(`A game has a non-text id (quote it, e.g. id: "${game.id}"): ${JSON.stringify(game.id)}`);
    else if (!game.id) errors.push("A game is missing its id");
    else if (seenIds.has(game.id)) errors.push(`Duplicate game id: ${game.id}`);
    else if (!/^[a-z0-9-]+$/.test(game.id)) errors.push(`Game id must be lowercase letters, numbers, and dashes: ${game.id}`);
    seenIds.add(game.id);

    if (!KINDS.includes(game.kind)) errors.push(`${label} has an unknown kind: ${game.kind}`);
    if (game.pinnedInvalid !== undefined) errors.push(`${label} pinned must be true or false: got ${JSON.stringify(game.pinnedInvalid)}`);
    if (!STATUSES.includes(game.status)) errors.push(`${label} has an unknown status: ${game.status}`);
    if (!GENRES.includes(game.genre)) errors.push(`${label} has an unknown genre: ${game.genre} (expected one of ${GENRES.join(", ")})`);
    if (!creatorIds.has(game.creator)) errors.push(`${label} references an unknown creator: ${game.creator}`);
    if (game.editorsInvalid !== undefined) {
      errors.push(`${label} editors must be a list like [michael]: got ${JSON.stringify(game.editorsInvalid)}`);
    }
    for (const editor of game.editors) {
      if (!creatorIds.has(editor)) errors.push(`${label} references an unknown editor: ${editor}`);
    }

    for (const field of ["name", "tagline", "description"]) {
      if (!game[field]) errors.push(`${label} is missing required field: ${field}`);
    }

    if (!game.added) errors.push(`${label} is missing required field: added`);
    else if (!isDate(game.added)) errors.push(`${label} has an invalid added date (expected YYYY-MM-DD): ${game.added}`);
    if (game.captured != null && !isDate(game.captured)) errors.push(`${label} has an invalid captured date (expected YYYY-MM-DD): ${game.captured}`);
    if (game.captured != null && !game.screenshot) errors.push(`${label} has a captured date but no screenshot`);

    if (!isHexColor(game.accent)) errors.push(`${label} has an invalid accent: ${show(game.accent)}`);
    if (!game.sourcePrivate && !isGitHubUrl(game.sourceUrl)) {
      errors.push(`${label} has an invalid source (expected an https://github.com/ URL or "private"): ${show(game.sourceUrl)}`);
    }
    if (!game.url) errors.push(`${label} is missing required field: url`);
    else if (!isUrl(game.url)) errors.push(`${label} has an invalid play URL: ${show(game.url)}`);
    if (game.status === "Live" && !game.screenshot) errors.push(`${label} is Live but has no screenshot`);
  }

  return errors;
}

// Render a value for an error message, quoting non-strings so e.g. a flow
// sequence shows as ["a","b"] rather than misleading joined text.
function show(value) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function isUrl(value) {
  return typeof value === "string" && /^https:\/\/\S+$/.test(value);
}

function isGitHubUrl(value) {
  return typeof value === "string" && /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/.test(value);
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isHexColor(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}
