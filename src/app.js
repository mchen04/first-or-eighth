import { loadData } from "./data.mjs";
import { GENRES } from "./lib/data.mjs";
import { planChunks } from "./chunk.mjs";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  route: { name: "home" },
  query: "",
  genre: "All",
  sort: "az",
  navOpen: false,
  ready: false
};

const app = document.querySelector("#app");
const desktopQuery = window.matchMedia("(min-width: 961px)");

let creators = {};
let games = [];

let shellRendered = false;
let mountedPage = null; // "library" | "creators" — the background page in #view-root

// Modal layer bookkeeping (shared by the nav drawer and the detail overlay).
let activeLayer = null; // "nav" | "detail" | null
let layerReturnFocus = null;
const scrollLock = { active: false, y: 0 };

// Where to send the user when the detail overlay closes.
let detailReturn = "#/";

// Pending "Copy link" label reset, so a rapid re-click owns the timer.
let copyResetTimer = null;

// Whether the open overlay was reached by an in-app push (vs a cold deep-link),
// so closing can collapse that history entry instead of stacking another.
let openedViaPush = false;

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

window.addEventListener("hashchange", onHashChange);
document.addEventListener("click", onClick);
document.addEventListener("input", onInput);
document.addEventListener("keydown", onKeydown);
desktopQuery.addEventListener("change", onDesktopChange);

boot();

async function boot() {
  try {
    const data = await loadData();
    creators = data.creators;
    games = data.games;
  } catch (error) {
    renderFatal(error);
    return;
  }
  state.ready = true;
  state.route = readRoute();
  normalizeUnresolvedHash();
  render();
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

function readRoute() {
  const hash = location.hash.replace(/^#\/?/, "");
  if (!hash) return { name: "home" };
  const [name, id] = hash.split("/");
  if (name === "game" && games.some((game) => game.id === id)) return { name: "game", id };
  if (name === "creators") return { name: "creators" };
  return { name: "home" };
}

function currentHash() {
  return location.hash || "#/";
}

// Repair the address bar so it always reflects the resolved view: an
// unresolvable game, an unknown route, or trailing junk segments
// (#/game/x/extra) are rewritten to the canonical hash. replaceState avoids a
// spurious history entry and does not re-trigger hashchange. A bare/empty home
// hash is left alone so a clean URL stays clean.
function normalizeUnresolvedHash() {
  const route = state.route;
  const canonical = route.name === "game" ? `#/game/${route.id}` : route.name === "creators" ? "#/creators" : "#/";
  if (canonical === "#/" && (location.hash === "" || location.hash === "#" || location.hash === "#/")) return;
  if (location.hash !== canonical) history.replaceState(null, "", canonical);
}

function onHashChange() {
  if (!state.ready) return;
  const previous = state.route.name;
  const next = readRoute();

  if (next.name === "game" && previous !== "game") {
    detailReturn = previous === "creators" ? "#/creators" : "#/";
    openedViaPush = true; // an in-app anchor pushed this entry; close via history.back()
  } else if (next.name !== "game") {
    openedViaPush = false; // left the overlay by any route; don't keep a stale flag
  }

  state.route = next;
  state.navOpen = false;
  normalizeUnresolvedHash();

  // Closing the overlay back to the page it was opened from preserves that
  // page's scroll position (via the scroll lock). Any other top-level
  // navigation — including opening a game elsewhere then leaving — starts at
  // the top, overriding the lock's restore.
  const returningToOrigin = previous === "game" && next.name !== "game" && currentHash() === detailReturn;

  render();

  if (next.name !== "game" && !returningToOrigin) {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}

function onDesktopChange() {
  if (desktopQuery.matches && state.navOpen) {
    state.navOpen = false;
    render();
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function onClick(event) {
  const actionEl = event.target.closest("[data-action]");
  if (!actionEl) return;
  if (handleAction(actionEl, event)) render();
}

function handleAction(actionEl, event) {
  switch (actionEl.dataset.action) {
    case "skip-content":
      event.preventDefault();
      document.querySelector("#view-root")?.focus({ preventScroll: false });
      return false;
    case "toggle-nav":
      state.navOpen = !state.navOpen;
      return true;
    case "close-nav":
      state.navOpen = false;
      return true;
    case "nav-link":
      state.navOpen = false;
      return actionEl.getAttribute("href") === currentHash();
    case "set-genre":
      state.genre = actionEl.dataset.genre;
      syncGenreChips();
      renderResults();
      return false;
    case "clear-filters": {
      state.query = "";
      state.genre = "All";
      const input = document.querySelector("[data-search]");
      if (input) input.value = "";
      syncGenreChips();
      renderResults();
      // Refocus search on pointer (desktop) devices only; on touch this would
      // re-open the on-screen keyboard unprompted.
      if (!window.matchMedia("(pointer: coarse)").matches) input?.focus();
      return false;
    }
    case "copy-link":
      copyCurrentLink(actionEl);
      return false;
    case "close-detail":
      closeDetail();
      return false;
    default:
      return false;
  }
}

// Collapse the pushed game entry so the browser Back button does not re-open a
// dismissed overlay; fall back to replacing the hash for a cold deep-link
// (where there is no prior in-app entry to go back to).
function closeDetail() {
  if (openedViaPush) {
    openedViaPush = false;
    history.back();
  } else {
    location.replace(`${location.pathname}${location.search}${detailReturn || "#/"}`);
  }
}

function onInput(event) {
  if (event.target.matches("[data-search]")) {
    state.query = event.target.value;
    renderResults();
    return;
  }
  if (event.target.matches("[data-sort]")) {
    state.sort = event.target.value;
    renderResults(true);
  }
}

function onKeydown(event) {
  const layer = currentLayer();
  if (!layer) return;

  if (event.key === "Tab") {
    trapFocus(event, layerElement(layer));
    return;
  }

  if (event.key === "Escape") {
    if (layer === "nav") {
      state.navOpen = false;
      render();
    } else {
      closeDetail();
    }
  }
}

// ---------------------------------------------------------------------------
// Render orchestration
// ---------------------------------------------------------------------------

function render() {
  if (!shellRendered) renderShell();
  renderBackground();
  renderOverlay();
  syncShellState();
}

function renderShell() {
  app.innerHTML = `
    <a class="skip-link" href="#view-root" data-action="skip-content">Skip to content</a>
    ${topbar()}
    <div id="view-root" tabindex="-1"></div>
    <div id="overlay-root"></div>
    ${footer()}
  `;
  shellRendered = true;
}

function renderBackground() {
  const viewRoot = document.querySelector("#view-root");
  // A game route keeps whatever page is already mounted behind the overlay
  // (defaulting to the library on a cold deep-link). Keeping that DOM intact
  // preserves the library's scroll/search state and lets focus return to the
  // exact card the overlay was opened from when it closes.
  const wanted =
    state.route.name === "creators" ? "creators" :
    state.route.name === "game" ? (mountedPage ?? "library") :
    "library";

  if (mountedPage === wanted) return;

  viewRoot.innerHTML = wanted === "creators" ? creatorsPage() : libraryPage();
  mountedPage = wanted;
  if (wanted === "library") renderResults();
  else renderCreatorGames();
}

let creatorToken = 0;

function renderCreatorGames() {
  const token = ++creatorToken;
  const queue = [...document.querySelectorAll("[data-creator-games]")].map((element) => {
    element.replaceChildren();
    const id = element.getAttribute("data-creator-games");
    return { element, rows: creatorList(id).listed.map((game) => creatorRow(game, id)), index: 0 };
  });
  let slot = 0;
  const step = () => {
    if (token !== creatorToken) return;
    let budget = 80;
    while (slot < queue.length && budget > 0) {
      const item = queue[slot];
      const slice = item.rows.slice(item.index, item.index + budget);
      item.index += slice.length;
      budget -= slice.length;
      if (slice.length) {
        const holder = document.createElement("template");
        holder.innerHTML = slice.join("");
        item.element.append(...holder.content.children);
      }
      if (item.index >= item.rows.length) slot += 1;
    }
    if (slot < queue.length) idle(step);
  };
  step();
}

function renderResults(reorder = false) {
  const host = document.querySelector("#game-results");
  if (!host) return;
  const list = filteredGames();
  if (reorder && reorderCards(host, list)) {
    updateResultsStatus(list);
    return;
  }
  renderGrid(host, list);
  updateResultsStatus(list);
}

let renderToken = 0;

const idle = window.requestIdleCallback
  ? (callback) => window.requestIdleCallback(callback, { timeout: 200 })
  : (callback) => setTimeout(callback, 1);

const heroPreloaded = new Set();

function preloadHero(id) {
  if (heroPreloaded.has(id)) return;
  const game = games.find((entry) => entry.id === id);
  if (!game || !game.screenshot) return;
  heroPreloaded.add(id);
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.href = assetUrl(game.screenshot.detail);
  link.setAttribute("imagesrcset", [["compact", 400], ["card", 640], ["detail", 1200]].map(([key, w]) => `${assetUrl(game.screenshot[key])} ${w}w`).join(", "));
  link.setAttribute("imagesizes", "(max-width: 840px) 100vw, 720px");
  document.head.appendChild(link);
}

function preloadCardHero(event) {
  const link = event.target.closest?.('a[href^="#/game/"]');
  const id = link?.getAttribute("href")?.replace("#/game/", "");
  if (id) preloadHero(id);
}

document.addEventListener("pointerdown", preloadCardHero, { passive: true });
document.addEventListener("focusin", preloadCardHero);

function renderGrid(host, list) {
  const token = ++renderToken;
  if (!list.length) {
    host.innerHTML = emptyState();
    return;
  }
  const plan = planChunks(list.length, 24, 120);
  host.innerHTML = gridMarkup(list.slice(0, plan.head), state.route.name !== "game");
  if (!plan.chunks.length) return;
  const grid = host.firstElementChild;
  let next = 0;
  const step = () => {
    if (token !== renderToken || !grid.isConnected) return;
    const [start, end] = plan.chunks[next++];
    const holder = document.createElement("template");
    holder.innerHTML = list.slice(start, end).map((game) => gameCard(game, false)).join("");
    grid.append(...holder.content.children);
    if (next < plan.chunks.length) idle(step);
  };
  idle(step);
}

function updateResultsStatus(list) {
  const status = document.querySelector("[data-results-status]");
  if (status) status.textContent = countLabel(list.length);
}

function reorderCards(host, list) {
  const grid = host.firstElementChild;
  if (!grid || !grid.classList.contains("game-grid")) return false;
  const cards = [...grid.children];
  if (cards.length !== list.length) return false;
  const byId = new Map(cards.map((card) => [card.querySelector("a.card-open")?.getAttribute("href")?.replace("#/game/", ""), card]));
  if (byId.has(undefined) || byId.size !== cards.length || !list.every((game) => byId.has(game.id))) return false;
  grid.append(...list.map((game) => byId.get(game.id)));
  [...grid.children].forEach((card, index) => {
    const image = card.querySelector("img");
    if (!image) return;
    image.loading = index === 0 ? "eager" : "lazy";
    if (index === 0) image.setAttribute("fetchpriority", "high");
    else image.removeAttribute("fetchpriority");
  });
  return true;
}

function countLabel(count) {
  return `${count} ${count === 1 ? "game or tool" : "games & tools"}`;
}

function renderOverlay() {
  const host = document.querySelector("#overlay-root");

  if (state.route.name !== "game") {
    document.title = BASE_TITLE;
    dismissOverlay(host);
    return;
  }

  const game = games.find((candidate) => candidate.id === state.route.id);
  if (!game) {
    document.title = BASE_TITLE;
    dismissOverlay(host);
    return;
  }
  document.title = `${game.name} — ${BASE_TITLE}`;
  if (host.dataset.gameId === game.id) return;

  // Already-open overlay swapping to a different game (e.g. a manual hash
  // change): move focus into the rebuilt panel. On a fresh open this stays
  // false so syncLayerFocus can record the trigger element for focus return.
  const wasOpen = activeLayer === "detail";

  host.innerHTML = detailOverlay(game);
  host.dataset.gameId = game.id;

  // Commit the closed state with a forced reflow, then flip to open so the
  // enter transition runs. This is deterministic (unlike rAF, which can be
  // throttled) and guarantees the panel ends in its visible position.
  const overlay = host.querySelector(".detail-overlay");
  if (overlay) {
    void overlay.offsetWidth;
    overlay.classList.add("is-open");
  }
  syncScrollAffordance(host);

  if (wasOpen) host.querySelector(".detail-panel")?.focus({ preventScroll: true });
}

// Show a bottom fade on the description region only while it actually overflows
// and is not scrolled to the end, so clipped text reads as scrollable. Also
// make it a tab stop only when it can scroll.
function syncScrollAffordance(host) {
  const scroll = host.querySelector(".detail-scroll");
  if (!scroll) return;
  const update = () => {
    const overflowing = scroll.scrollHeight - scroll.clientHeight > 1;
    const atBottom = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1;
    scroll.classList.toggle("show-fade", overflowing && !atBottom);
    scroll.tabIndex = overflowing ? 0 : -1;
  };
  update();
  scroll.addEventListener("scroll", update, { passive: true });
  // Recompute after font-swap reflow and on rotation/resize. The observer is
  // GC'd with the node when the overlay's innerHTML is replaced/cleared.
  if (typeof ResizeObserver === "function") new ResizeObserver(update).observe(scroll);
}

// Play the close transition, then tear down the DOM — unless a new overlay
// opened in the meantime (dataset.gameId set again).
function dismissOverlay(host) {
  if (!host.dataset.gameId) return;
  delete host.dataset.gameId;

  const overlay = host.querySelector(".detail-overlay");
  if (!overlay) {
    host.innerHTML = "";
    return;
  }

  const clear = () => {
    if (!host.dataset.gameId) host.innerHTML = "";
  };

  if (prefersReducedMotion()) {
    clear();
    return;
  }

  overlay.classList.remove("is-open");
  overlay.style.pointerEvents = "none";
  // Take the fading overlay out of the tab order and hit-testing immediately,
  // while the background is being un-inerted in the same render pass.
  overlay.toggleAttribute("inert", true);

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    overlay.removeEventListener("transitionend", onEnd);
    clear();
  };
  // Wait for the panel's own transition, ignoring the scrim/buttons bubbling up.
  const onEnd = (event) => {
    if (event.target === overlay || event.target === overlay.querySelector(".detail-panel")) finish();
  };
  overlay.addEventListener("transitionend", onEnd);
  window.setTimeout(finish, 280);
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function syncShellState() {
  const layer = currentLayer();
  const overlayActive = layer !== null;

  // Capture the trigger to return focus to BEFORE inert blurs it. Applying
  // inert to an ancestor of the focused element (the card or hamburger) blurs
  // it synchronously, so this must happen before the setInert calls below.
  if (layer && !activeLayer) {
    const active = document.activeElement;
    layerReturnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
  }

  const navToggle = document.querySelector("[data-action='toggle-nav']");
  navToggle?.setAttribute("aria-expanded", String(state.navOpen));
  navToggle?.setAttribute("aria-label", state.navOpen ? "Close menu" : "Open menu");
  document.querySelector(".mobile-scrim")?.classList.toggle("is-open", state.navOpen);

  setInert(".topbar", overlayActive);
  setInert("#view-root", overlayActive);
  setInert(".footer", overlayActive);

  const drawer = document.querySelector(".mobile-drawer");
  if (drawer) {
    drawer.classList.toggle("is-open", state.navOpen);
    drawer.setAttribute("aria-hidden", String(!state.navOpen));
    drawer.setAttribute("aria-modal", String(state.navOpen));
    drawer.toggleAttribute("inert", !state.navOpen);
  }

  for (const link of document.querySelectorAll("[data-route]")) {
    const active = link.dataset.route === routeId();
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }

  syncScrollLock(overlayActive);
  syncLayerFocus(layer);
}

// ---------------------------------------------------------------------------
// Modal layer helpers (drawer + detail overlay)
// ---------------------------------------------------------------------------

function currentLayer() {
  if (state.navOpen) return "nav";
  if (state.route.name === "game") return "detail";
  return null;
}

function layerElement(layer) {
  if (layer === "nav") return document.querySelector(".mobile-drawer");
  if (layer === "detail") return document.querySelector(".detail-panel");
  return null;
}

function syncScrollLock(shouldLock) {
  if (shouldLock && !scrollLock.active) {
    scrollLock.y = window.scrollY;
    document.body.style.top = `-${scrollLock.y}px`;
    document.body.classList.add("scroll-lock");
    scrollLock.active = true;
  } else if (!shouldLock && scrollLock.active) {
    scrollLock.active = false;
    document.body.classList.remove("scroll-lock");
    document.body.style.top = "";
    window.scrollTo({ top: scrollLock.y, behavior: "auto" });
  }
}

function syncLayerFocus(layer) {
  // The return target was captured in syncShellState() before inert ran (see
  // there). A drawer -> detail hand-off keeps the original trigger because
  // layerReturnFocus is only (re)captured on the no-layer -> layer transition.
  if (layer && layer !== activeLayer) {
    // The detail panel is a labelled dialog (role + aria-labelledby), so focus
    // the container itself to announce the game title; the drawer focuses its
    // first link.
    if (layer === "detail") layerElement(layer)?.focus({ preventScroll: true });
    else focusInto(layerElement(layer));
  } else if (!layer && activeLayer) {
    // Restore focus to the trigger, falling back to the main content so focus
    // never lands on <body> if the trigger was removed or inert-ed.
    const target = layerReturnFocus?.isConnected && !layerReturnFocus.closest("[inert]")
      ? layerReturnFocus
      : document.querySelector("#view-root");
    target?.focus({ preventScroll: true });
    layerReturnFocus = null;
  }

  activeLayer = layer;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusInto(element) {
  if (!element || element.contains(document.activeElement)) return;
  const focusable = element.querySelector(FOCUSABLE);
  (focusable || element).focus({ preventScroll: true });
}

function trapFocus(event, container) {
  if (!container) return;
  const focusable = [...container.querySelectorAll(FOCUSABLE)];
  if (!focusable.length) {
    event.preventDefault();
    container.focus({ preventScroll: true });
    return;
  }

  const first = focusable[0];
  const last = focusable.at(-1);

  if (!container.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus({ preventScroll: true });
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus({ preventScroll: true });
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}

const INERT_SUPPORTED = typeof HTMLElement !== "undefined" && "inert" in HTMLElement.prototype;

function setInert(selector, inert) {
  const element = document.querySelector(selector);
  if (!element) return;
  element.toggleAttribute("inert", inert);
  // Fallback for engines without inert (older Safari): hide from AT too.
  if (!INERT_SUPPORTED) element.toggleAttribute("aria-hidden", inert);
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

const BASE_TITLE = "First or Eighth";

const NAV_LINKS = [
  ["home", "Games & tools", "#/"],
  ["creators", "Builders", "#/creators"]
];

function topbar() {
  return `
    <header class="topbar">
      <a class="brand" href="#/" aria-label="First or Eighth home">
        <span class="brand-mark" aria-hidden="true"></span>
        <span>FIRST_OR_EIGHTH</span>
      </a>
      <nav class="desktop-nav" aria-label="Primary">
        ${NAV_LINKS.map(([id, label, href]) => navLink(id, label, href)).join("")}
      </nav>
      <div class="topbar-right">
        <span class="online-pill"><span class="status-dot" aria-hidden="true"></span>${onlineCount()} online<span class="sr-only"> live games and tools</span></span>
        <button class="icon-button" data-action="toggle-nav" aria-controls="mobile-drawer" aria-label="${state.navOpen ? "Close menu" : "Open menu"}" aria-expanded="${state.navOpen}">
          <span></span><span></span><span></span>
        </button>
      </div>
    </header>
    <div class="mobile-scrim ${state.navOpen ? "is-open" : ""}" data-action="close-nav"></div>
    <aside
      id="mobile-drawer"
      class="mobile-drawer ${state.navOpen ? "is-open" : ""}"
      aria-label="Mobile navigation"
      aria-hidden="${state.navOpen ? "false" : "true"}"
      aria-modal="${state.navOpen ? "true" : "false"}"
      role="dialog"
      tabindex="-1"
      ${state.navOpen ? "" : "inert"}
    >
      <button class="drawer-close" data-action="close-nav" aria-label="Close menu">
        <span></span><span></span>
      </button>
      ${NAV_LINKS.map(([id, label, href]) => navLink(id, label, href, "nav-link")).join("")}
      <div class="drawer-foot">
        <span class="status-dot" aria-hidden="true"></span>
        ${games.length} games &amp; tools in rotation
      </div>
    </aside>
  `;
}

function navLink(id, label, href, action = "") {
  const active = id === routeId();
  return `<a class="${active ? "is-active" : ""}"${active ? ` aria-current="page"` : ""} href="${escapeAttr(href)}" data-route="${escapeAttr(id)}" ${action ? `data-action="${escapeAttr(action)}"` : ""}>${escapeHtml(label)}</a>`;
}

function footer() {
  return `
    <footer class="footer">
      <span>FIRST_OR_EIGHTH — GAMES &amp; TOOLS</span>
      <span class="footer-creators">
        ${sortedCreators().map(([, creator]) => `
          <span class="footer-person"><span class="person-dot" style="--person:${escapeAttr(safeColor(creator.color))}"></span>${escapeHtml(creator.name)}</span>
        `).join("")}
      </span>
      <span>No ads / no tracking / no coins</span>
    </footer>
  `;
}

// ---------------------------------------------------------------------------
// Library page
// ---------------------------------------------------------------------------

function libraryPage() {
  const genres = ["All", ...GENRES.filter((genre) => games.some((game) => game.genre === genre))];
  const wipCount = games.filter((game) => game.status === "WIP").length;
  const filtered = filteredGames();

  return `
    <main class="page" data-page="library">
      <section class="library-head">
        <div>
          <h1>Games &amp; tools.</h1>
          <p>Everything we've built for the group — games to play and tools we actually use.</p>
        </div>
        <span>${games.length} games &amp; tools${wipCount ? ` / ${wipCount} WIP` : ""}</span>
      </section>

      <section class="controls" aria-label="Game and tool filters">
        <label class="search-box">
          <span>Search</span>
          <input data-search type="search" value="${escapeAttr(state.query)}" placeholder="Search games &amp; tools" />
        </label>
        <label class="sort-box">
          <span>Sort</span>
          <select data-sort>
            ${option("az", "A to Z")}
            ${option("newest", "Newest")}
            ${option("creator", "Builder")}
            ${option("status", "Live first")}
          </select>
        </label>
      </section>

      ${genres.length > 2 ? chipRow(genres) : ""}

      <span class="sr-only" data-results-status role="status" aria-live="polite" aria-atomic="true">${countLabel(filtered.length)}</span>
      <div class="game-results" id="game-results"></div>
    </main>
  `;
}

function chipRow(genres) {
  return `
    <section class="chip-row" role="group" aria-label="Genre filters">
      ${genres.map((genre) => `
        <button class="chip ${state.genre === genre ? "is-active" : ""}" aria-pressed="${state.genre === genre}" data-action="set-genre" data-genre="${escapeAttr(genre)}">
          ${escapeHtml(genre)}
        </button>
      `).join("")}
    </section>
  `;
}

function syncGenreChips() {
  for (const chip of document.querySelectorAll(".chip[data-genre]")) {
    const on = chip.dataset.genre === state.genre;
    chip.classList.toggle("is-active", on);
    chip.setAttribute("aria-pressed", String(on));
  }
}

function gridMarkup(list, prioritizeFirst = true) {
  return list.length ? `<section class="game-grid">${list.map((game, index) => gameCard(game, prioritizeFirst && index === 0)).join("")}</section>` : emptyState();
}

function filteredGames() {
  const query = state.query.trim().toLowerCase();
  const list = games.filter((game) => {
    if (state.genre !== "All" && game.genre !== state.genre) return false;
    if (!query) return true;
    return searchText(game).includes(query);
  });
  const sorter = sorters[state.sort] ?? sorters.az;
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || sorter(a, b));
}

function searchText(game) {
  const people = [game.creator, ...game.editors].map((id) => creators[id]?.name ?? "").join(" ");
  return `${game.name} ${game.kind} ${game.genre} ${game.tagline} ${game.description} ${people} ${game.status} ${game.added} ${game.url} ${game.sourceUrl}`.toLowerCase();
}

const sorters = {
  az: byGameName,
  newest: (a, b) => String(b.added ?? "").localeCompare(String(a.added ?? "")) || byGameName(a, b),
  creator: (a, b) => (creators[a.creator]?.name ?? "").localeCompare(creators[b.creator]?.name ?? "") || byGameName(a, b),
  status: (a, b) => statusRank(a.status) - statusRank(b.status) || byGameName(a, b)
};

const STATUS_RANK = { Live: 0, WIP: 1 };

function statusRank(status) {
  return STATUS_RANK[status] ?? 3;
}

function byGameName(a, b) {
  return a.name.localeCompare(b.name, undefined, { numeric: true });
}

function option(value, label) {
  return `<option value="${escapeAttr(value)}" ${state.sort === value ? "selected" : ""}>${escapeHtml(label)}</option>`;
}

function gameCard(game, first = false) {
  return `
    <article class="game-card surface${game.pinned ? " is-pinned" : ""}" style="--accent:${escapeAttr(safeColor(game.accent))}">
      ${statusBadge(game.status)}
      ${game.pinned ? `<span class="pin-badge">Pinned</span>` : ""}
      <a class="card-open" href="#/game/${escapeAttr(game.id)}" aria-label="Open ${escapeAttr(game.name)} details">
        ${thumb(game, false, first)}
      </a>
      <div class="card-body">
        <div class="card-title-row">
          <h2>${escapeHtml(game.name)}</h2>
          <span class="year-pill">${escapeHtml(game.year)}</span>
        </div>
        <p class="card-tagline">${escapeHtml(game.tagline)}</p>
        <div class="card-foot">
          ${personPill(game.creator, game.editors.length)}
          <span>${escapeHtml(game.genre)}</span>
        </div>
        <div class="card-actions">
          ${cardPlayLink(game)}
          ${sourceAction(game, "card-link")}
        </div>
      </div>
    </article>
  `;
}

function emptyState() {
  const onlySearch = state.genre === "All" && state.query.trim() !== "";
  const helper = onlySearch ? "Try a different search." : "Try a different search or clear the genre filter.";
  const action = onlySearch ? "Clear search" : "Clear filters";
  return `
    <section class="empty-state surface">
      <h2>Nothing here.</h2>
      <p>${helper}</p>
      <button class="button button-secondary" data-action="clear-filters">${action}</button>
    </section>
  `;
}

// ---------------------------------------------------------------------------
// Detail overlay
// ---------------------------------------------------------------------------

function detailOverlay(game) {
  const status = game.status;

  return `
    <div class="detail-overlay" role="presentation">
      <div class="detail-scrim" data-action="close-detail" aria-hidden="true"></div>
      <div
        class="detail-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        tabindex="-1"
        style="${accentStyle(game.accent)}"
      >
        <button class="detail-close" data-action="close-detail" aria-label="Close details">
          <span></span><span></span>
        </button>

        <div class="detail-media">
          ${statusBadge(status, true)}
          ${thumb(game, true)}
        </div>

        <div class="detail-body">
          <div class="detail-header">
            <p class="eyebrow ${statusClass(status)}">${statusLabel(status)}</p>
            <h1 class="detail-title" id="detail-title">${escapeHtml(game.name)}</h1>
            <p class="detail-tagline">${escapeHtml(game.tagline)}</p>
            <div class="detail-tags">
              ${game.pinned ? `<span class="tag">Pinned</span>` : ""}
              <span class="tag">${escapeHtml(game.genre)}</span>
              <span class="tag">${escapeHtml(game.year)}</span>
            </div>
            <div class="detail-credits" role="group" aria-label="Built by">
              ${creditPill(game.creator, "Creator")}
              ${game.editors.map((id) => creditPill(id, "Editor")).join("")}
            </div>
          </div>

          <div class="detail-scroll" role="region" aria-label="${escapeAttr(game.name)} description">
            <p class="detail-desc">${escapeHtml(game.description)}</p>
          </div>

          <div class="detail-actions ${game.url ? "" : "is-duo"}">
            ${game.url
              ? `${playButton(game, game.kind === "tool" ? "Open" : "Play")}
            ${sourceAction(game, "button button-secondary")}`
              : sourceAction(game, "button")}
            <button class="button button-secondary" data-action="copy-link">Copy link</button>
            <span class="sr-only" data-detail-status aria-live="polite" aria-atomic="true"></span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function creditPill(id, role) {
  const person = creators[id];
  if (!person) return "";
  return `
    <a class="credit-pill" href="${escapeAttr(safeUrl(person.githubUrl))}" target="_blank" rel="noreferrer noopener" aria-label="${escapeAttr(`${person.name}, ${role} — opens GitHub in a new tab`)}">
      <span class="person-dot" style="--person:${escapeAttr(safeColor(person.color))}" aria-hidden="true"></span>
      <span class="credit-name">${escapeHtml(person.name)}</span>
      <span class="credit-role">${escapeHtml(role)}</span>
      <span class="credit-ext" aria-hidden="true">↗</span>
    </a>
  `;
}

// ---------------------------------------------------------------------------
// Creators page
// ---------------------------------------------------------------------------

function creatorsPage() {
  return `
    <main class="page" data-page="creators">
      <section class="library-head">
        <div>
          <h1>Builders.</h1>
          <p>Us, and what we've shipped.</p>
        </div>
      </section>
      <section class="creator-grid">
        ${sortedCreators().map(([id, creator]) => creatorCard(id, creator)).join("")}
      </section>
    </main>
  `;
}

function creatorList(id) {
  const created = games.filter((game) => game.creator === id);
  const edited = games.filter((game) => game.editors.includes(id));
  const listed = [...created, ...edited.filter((game) => !created.includes(game))].sort(byGameName);
  return { created, edited, listed };
}

function creatorRow(game, id) {
  return `
            <a href="#/game/${escapeAttr(game.id)}">
              <span>${escapeHtml(game.name)}${game.status === "WIP" ? `<small class="inline-wip">WIP</small>` : ""}</span>
              <small>${game.creator === id ? "Creator" : "Editor"}</small>
            </a>
          `;
}

function creatorCard(id, creator) {
  const { created, edited, listed } = creatorList(id);
  const isTester = creator.tickets != null;

  return `
    <article class="creator-card surface">
      <div class="creator-head">
        <span class="person-orb" style="--person:${escapeAttr(safeColor(creator.color))}" aria-hidden="true"></span>
        <div>
          <h2>${escapeHtml(creator.name)}</h2>
          ${isTester ? `<span class="creator-handle">Tester</span>` : `<a class="creator-handle" href="${escapeAttr(safeUrl(creator.githubUrl))}" target="_blank" rel="noreferrer noopener" aria-label="${escapeAttr(`${creator.name} on GitHub (${creator.handle}) — opens in a new tab`)}">${escapeHtml(creator.handle)}</a>`}
        </div>
      </div>
      ${creator.bio ? `<p>${escapeHtml(creator.bio)}</p>` : ""}
      <div class="creator-stats">
        ${isTester ? `<span><strong>${creator.tickets}</strong> tickets submitted</span>` : `
        <span><strong>${created.length}</strong> created</span>
        <span><strong>${edited.length}</strong> edited</span>`}
      </div>
      ${listed.length ? `<div class="creator-games" data-creator-games="${escapeAttr(id)}"></div>` : ""}
    </article>
  `;
}

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

function thumb(game, big = false, first = false) {
  const image = game.screenshot;
  return `
    <div class="thumb ${big ? "big" : ""} ${game.status === "WIP" ? "is-wip" : ""}" style="${accentStyle(game.accent)}">
      ${image ? screenshotImage(game, image, big, first) : `<span class="thumb-pattern" aria-hidden="true"></span>`}
      <span class="thumb-tag" aria-hidden="true">${image ? captureLabel(game) : "[ thumbnail ]"}</span>
    </div>
  `;
}

const captureLabels = new Map();

function captureLabel(game) {
  const captured = game.captured;
  if (!captured) return "Live capture";
  let label = captureLabels.get(captured);
  if (label === undefined) {
    const date = new Date(`${captured}T00:00:00Z`);
    label = Number.isNaN(date.getTime())
      ? "Live capture"
      : `Captured ${date.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${date.getUTCFullYear()}`;
    captureLabels.set(captured, label);
  }
  return label;
}

function screenshotImage(game, image, big, first = false) {
  const sizes = big ? "(max-width: 840px) 100vw, 720px" : "(max-width: 520px) calc(100vw - 32px), 360px";
  const priority = big || first ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  return `
    <picture>
      <source type="image/webp" srcset="${escapeAttr(assetUrl(image.compact))} 400w, ${escapeAttr(assetUrl(image.card))} 640w${big ? "" : `, ${escapeAttr(assetUrl(image.wide))} 800w, ${escapeAttr(assetUrl(image.large))} 1080w`}, ${escapeAttr(assetUrl(image.detail))} 1200w" sizes="${sizes}" />
      <img src="${escapeAttr(assetUrl(image.fallback))}" width="1440" height="900" alt="${escapeAttr(`${game.name} screenshot`)}" ${priority} />
    </picture>
  `;
}

function assetUrl(path) {
  const version = window.__assetVersion;
  return version ? `${path}?v=${version}` : path;
}

function playButton(game, label) {
  if (!game.url) return `<button class="button is-disabled" disabled>${escapeHtml(label)}</button>`;
  return `<a class="button" href="${escapeAttr(safeUrl(game.url))}" target="_blank" rel="noreferrer noopener" aria-label="${escapeAttr(`${label} ${game.name} — opens in a new tab`)}">${escapeHtml(label)}</a>`;
}

function cardPlayLink(game) {
  if (!game.url) {
    return `<button class="card-link is-disabled" disabled>Not live</button>`;
  }
  const label = game.kind === "tool" ? "Open" : "Play";
  return `<a class="card-link is-primary" href="${escapeAttr(safeUrl(game.url))}" target="_blank" rel="noreferrer noopener" aria-label="${escapeAttr(`${label} ${game.name} — opens in a new tab`)}">${label}</a>`;
}

function sourceAction(game, classes) {
  if (game.sourcePrivate) return privateSourceNote(classes);
  return externalLink(classes, game.sourceUrl, game.url ? "GitHub" : "Follow on GitHub", game.name);
}

function privateSourceNote(classes) {
  return `<span class="${classes} is-note">Private source</span>`;
}

function externalLink(classes, url, label, name) {
  return `<a class="${classes}" href="${escapeAttr(safeUrl(url))}" target="_blank" rel="noreferrer noopener" aria-label="${escapeAttr(`${label}${name ? ` ${name}` : ""} — opens in a new tab`)}">${escapeHtml(label)}</a>`;
}

function personPill(id, editorCount = 0) {
  const person = creators[id];
  if (!person) return "";
  return `
    <span class="person-pill">
      <span class="person-dot" style="--person:${escapeAttr(safeColor(person.color))}" aria-hidden="true"></span>
      ${escapeHtml(person.name)}${editorCount ? ` <small>+${editorCount}</small>` : ""}
    </span>
  `;
}

function statusBadge(status, decorative = false) {
  if (status !== "WIP") return "";
  // On the card the badge is the only status cue, so it announces itself; in the
  // detail overlay the eyebrow already says the status, so hide it.
  return decorative
    ? `<span class="status-badge ${statusClass(status)}" aria-hidden="true"><span></span>WIP</span>`
    : `<span class="status-badge ${statusClass(status)}" role="img" aria-label="${statusLabel(status)}"><span></span>WIP</span>`;
}

function statusClass(status) {
  if (status === "WIP") return "is-wip";
  return "is-live";
}

function statusLabel(status) {
  if (status === "WIP") return "Work in progress";
  return "Live";
}

async function copyCurrentLink(button) {
  const announce = (message) => {
    const status = button.closest(".detail-panel")?.querySelector("[data-detail-status]");
    if (status) status.textContent = message;
  };
  const reset = () => {
    window.clearTimeout(copyResetTimer);
    copyResetTimer = window.setTimeout(() => {
      button.textContent = "Copy link";
      button.classList.remove("is-copied");
    }, 1200);
  };
  const succeed = () => {
    button.textContent = "Copied";
    button.classList.add("is-copied");
    announce("Link copied");
    reset();
  };

  try {
    await navigator.clipboard.writeText(location.href);
    succeed();
  } catch {
    if (legacyCopy(location.href)) {
      succeed();
    } else {
      button.textContent = "Copy failed";
      announce("Copy failed");
      reset();
    }
  }
}

// Fallback for non-secure origins / older browsers where the async Clipboard
// API is unavailable.
function legacyCopy(text) {
  try {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    return ok;
  } catch {
    return false;
  }
}

function renderFatal(error) {
  app.innerHTML = `
    <main class="page">
      <section class="empty-state surface">
        <h2>Couldn't load the games.</h2>
        <p>${escapeHtml(error.message)}</p>
      </section>
    </main>
  `;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function routeId() {
  // On a game route, highlight the nav entry for the page the overlay sits over.
  if (state.route.name === "game") return mountedPage === "creators" ? "creators" : "home";
  return state.route.name;
}

function sortedCreators() {
  return Object.entries(creators).sort(([, a], [, b]) => a.name.localeCompare(b.name));
}

function onlineCount() {
  return games.filter((game) => game.status === "Live" && game.url).length;
}

function shade(hex, amount) {
  const number = Number.parseInt(hex.replace("#", ""), 16);
  const red = clamp((number >> 16) + amount);
  const green = clamp(((number >> 8) & 255) + amount);
  const blue = clamp((number & 255) + amount);
  return `#${((1 << 24) + (red << 16) + (green << 8) + blue).toString(16).slice(1)}`;
}

function clamp(value) {
  return Math.max(0, Math.min(255, value));
}

// Only ever emit https:// links into href attributes, so a bad/hostile value
// in the data can never become a javascript:/data: URL.
function safeUrl(value) {
  return /^https:\/\//i.test(value) ? value : "#";
}

// Only ever emit a literal hex color into inline style, so a bad value can
// never inject CSS (and shade() never receives NaN-producing input).
function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#888888";
}

function accentStyle(accent) {
  const color = safeColor(accent);
  return `--accent:${escapeAttr(color)}; --accent-dark:${escapeAttr(shade(color, -70))}`;
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
