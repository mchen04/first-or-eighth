import { readFileSync, readdirSync, statSync } from "node:fs";
import { loadDataSync, fromRoot } from "../src/lib/node.mjs";
import { validateData, SCREENSHOT_CONTRACT } from "../src/lib/data.mjs";
import { assertImageContract } from "./image-metadata.mjs";
import { bundleApp, embeddedBundle, dataPayload, embeddedData, cssPayload, embeddedCss, assetVersion } from "./bundle.mjs";

const failures = [];
const fail = (message) => failures.push(message);

const expectedCssFiles = [
  "styles.css",
  "css/shell.css",
  "css/primitives.css",
  "css/library.css",
  "css/detail.css",
  "css/creators.css",
  "css/responsive.css"
];

// --- Data: parse + normalize + validate the canonical YAML --------------------

let data;
try {
  data = loadDataSync();
} catch (error) {
  fail(`Could not load YAML data: ${error.message}`);
}

if (data) {
  for (const error of validateData(data)) fail(`Data: ${error}`);
}

const games = data?.games ?? [];
if (data && !games.length) fail("No games defined in data/games.yaml");

for (const game of games) {
  if (game.screenshot && !game.captured) fail(`${game.name} has a screenshot but no captured date`);
  if (!game.screenshot && exists(`assets/${game.id}.png`)) fail(`${game.name} uses the placeholder but still has assets/${game.id}.png`);
  if (!game.screenshot && exists(`assets/${game.id}-card.webp`)) fail(`${game.name} uses the placeholder but still has assets/${game.id}-card.webp`);
  if (!game.screenshot && exists(`assets/${game.id}-detail.webp`)) fail(`${game.name} uses the placeholder but still has assets/${game.id}-detail.webp`);
}

// --- Files exist --------------------------------------------------------------

const screenshotFiles = games.flatMap((game) => (game.screenshot ? Object.values(game.screenshot) : []));
const requiredFiles = [
  "index.html",
  "favicon.svg",
  "src/app.js",
  "src/data.mjs",
  "src/lib/yaml.mjs",
  "src/lib/data.mjs",
  "src/lib/node.mjs",
  "data/creators.yaml",
  "data/games.yaml",
  "scripts/generate-screenshots.mjs",
  "scripts/image-metadata.mjs",
  "README.md",
  ...expectedCssFiles,
  ...screenshotFiles
];

for (const file of requiredFiles) {
  if (!exists(file)) fail(`Missing required file: ${file}`);
}

// --- index.html links the stylesheet set in order ----------------------------

const html = exists("index.html") ? readText("index.html") : "";
const js = exists("src/app.js") ? readText("src/app.js") : "";

const embeddedStyle = embeddedCss(html);
if (embeddedStyle === null) {
  fail("index.html is missing the stylesheet block (run npm run build)");
} else if (embeddedStyle !== cssPayload()) {
  fail("index.html stylesheet block is out of date with css/ (run npm run build)");
}

if (/<link\b[^>]*rel="stylesheet"/i.test(html)) {
  fail("index.html must not link stylesheets; the build inlines them");
}
if (/<link\b[^>]*rel="modulepreload"/i.test(html)) {
  fail("index.html must not modulepreload sources; the build inlines the bundle");
}
if (bundleApp().length > 26000) {
  fail("the app bundle has grown past 26 KB; check the added code before shipping");
}
if (cssPayload().length > 27000) {
  fail("the inlined stylesheet has grown past 27 KB; check the added rules before shipping");
}
const fontDir = fromRoot("assets/fonts");
const fontFiles = new Set([...html.matchAll(/assets\/fonts\/([^?"')]+\.woff2)/g)].map((match) => match[1]));
const fontBytes = [...fontFiles].reduce((sum, name) => sum + statSync(`${fontDir}/${name}`).size, 0);
if (fontBytes > 22000) {
  fail(`the webfont payload is ${fontBytes} bytes; re-subset before shipping`);
}
if (!html.includes(`href="assets/fonts/space-grotesk-2.woff2?v=${assetVersion()}"`)) {
  fail("the font preload must carry the current asset version or the font loads twice");
}

const homeAt = html.indexOf("<!--app:homepreload:start-->");
const dataAt = html.indexOf("<!--app:data:start-->");
if (homeAt === -1 || homeAt > dataAt) {
  fail("the home preload must come before the data block so the image starts earlier");
}
if (!html.includes(`assets/twenty-five-detail.webp?v=${assetVersion()}`)) {
  fail("the home preload must carry the current asset version");
}
if (loadDataSync().games[0].id !== "twenty-five") {
  fail("the home preload hardcodes twenty-five; the first game must stay first");
}
const preloadAt = html.indexOf("const deepLink");
const shotList = `,${loadDataSync().games.filter((game) => game.screenshot).map((game) => game.id).join(",")},`;
if (dataAt === -1) {
  fail("index.html is missing the embedded data block");
} else if (preloadAt === -1) {
  fail("the deep-link preload is missing");
} else if (preloadAt > dataAt) {
  fail("the deep-link preload must come before the data block so the image starts earlier");
} else if (!html.includes(`"${shotList}".includes("," + deepLink[1] + ",")`)) {
  fail("the deep-link preload id list is out of date with the data");
} else if (!html.includes('backdrop.setAttribute("imagesizes", "(max-width: 520px) calc(100vw - 32px), 360px")')) {
  fail("the deep-link backdrop preload must use the library card sizes");
} else if (!html.includes(`?v=${assetVersion()}`)) {
  fail("the deep-link preload must carry the current asset version");
}

for (const snippet of ["First or Eighth", "favicon.svg"]) {
  if (!html.includes(snippet)) fail(`index.html does not include ${snippet}`);
}

const embedded = embeddedBundle(html);
if (embedded === null) {
  fail("index.html is missing the app bundle markers (run npm run build)");
} else if (embedded !== `<script>${bundleApp()}</script>`) {
  fail("index.html app bundle is out of date with src/ (run npm run build)");
}

const embeddedYaml = embeddedData(html);
if (embeddedYaml === null) {
  fail("index.html is missing the app data markers (run npm run build)");
} else if (embeddedYaml !== dataPayload()) {
  fail("index.html embedded data is out of date with data/ (run npm run build)");
}

const covered = new Set(JSON.parse(readText("scripts/font-coverage.json")).codepoints);
for (const file of ["index.html", "src/app.js", "src/data.mjs", "src/lib/data.mjs", "data/games.yaml", "data/creators.yaml"]) {
  for (const char of readText(file)) {
    const point = char.codePointAt(0);
    if (point < 32 || point === 127) continue;
    if (!covered.has(point)) {
      fail(`${file} uses "${char}" (U+${point.toString(16).toUpperCase().padStart(4, "0")}), which the subset mono webfont does not cover; re-subset assets/fonts/jetbrains-mono-5.woff2 and refresh scripts/font-coverage.json`);
      break;
    }
  }
}

if (html.includes('href="data:,"')) fail("index.html still suppresses the favicon with href=\"data:,\"");

for (const snippet of ['rel="canonical"', 'property="og:url"', 'property="og:image"', 'name="twitter:card"', 'content="summary_large_image"', "assets/og.png"]) {
  if (!html.includes(snippet)) fail(`index.html does not include ${snippet}`);
}

// --- CSS contracts ------------------------------------------------------------

const css = expectedCssFiles.map(readText).join("\n");

for (const rule of [
  "@media (max-width: 840px)",
  "@media (max-width: 520px)",
  "@media (orientation: landscape) and (max-height: 500px)",
  ".mobile-drawer",
  ".detail-overlay",
  ".detail-actions",
  "body.scroll-lock"
]) {
  if (!css.includes(rule)) fail(`Linked stylesheet set is missing rule: ${rule}`);
}

for (const stale of [".detail-hero", ".kv-grid", ".back-link", ".related-grid"]) {
  if (css.includes(stale)) fail(`Stylesheets still contain pre-overlay detail rule: ${stale}`);
}

// --- app.js contracts ---------------------------------------------------------

for (const forbidden of ["statsPage", "#/stats", "hero(", "#/about", "aboutPage", "about-page", "about-copy"]) {
  if (js.includes(forbidden)) fail(`src/app.js still includes removed design element: ${forbidden}`);
}

if (!js.includes('sort: "az"')) fail("src/app.js should default to alphabetical sorting");
if (!js.includes("onlineCount()")) fail("src/app.js should derive the online count from data");
if (!js.includes('loadData')) fail("src/app.js should load data from the YAML loader");

// --- Screenshots: derived names + image contracts -----------------------------

for (const game of games) {
  if (!game.screenshot) continue;
  verifyScreenshotSet(game);
}

// Renamed/legacy artifacts must not linger.
if (exists("assets")) {
  for (const name of readdirSync(fromRoot("assets"))) {
    if (name.startsWith("shot-")) fail(`Legacy screenshot name should be renamed to its game id: assets/${name}`);
    if (name.startsWith("thumb-") && name.endsWith(".svg")) fail(`Unused thumbnail artifact should not be checked in: assets/${name}`);
  }
  const referenced = html;
  const orphans = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(`${dir}/${entry.name}`, rel);
      else if (!referenced.includes(rel)) orphans.push(rel);
    }
  };
  walk(fromRoot("assets"), "assets");
  for (const rel of orphans) fail(`unreferenced asset: ${rel}; remove it before shipping`);
}

// --- Report -------------------------------------------------------------------

if (failures.length) {
  console.error(`Static site checks failed (${failures.length}):`);
  for (const message of failures) console.error(`  - ${message}`);
  process.exit(1);
}

console.log(`Static site checks passed (${games.length} games & tools).`);

// --- Helpers ------------------------------------------------------------------

function verifyScreenshotSet(game) {
  for (const [kind, contract] of Object.entries(SCREENSHOT_CONTRACT)) {
    const file = game.screenshot[kind];
    if (!exists(file)) {
      fail(`${game.name} ${kind} screenshot is missing: ${file}`);
      continue;
    }
    assertImageContract(fromRoot(file), contract, `${game.name} ${kind}`, fail);
  }
}

function exists(path) {
  try {
    statSync(fromRoot(path));
    return true;
  } catch {
    return false;
  }
}

function readText(path) {
  return readFileSync(fromRoot(path), "utf8");
}

function linkStylesheet(tag) {
  const rel = attr(tag, "rel");
  const href = attr(tag, "href");
  if (!rel || !href) return "";
  if (!rel.split(/\s+/).includes("stylesheet")) return "";
  // Only count local stylesheets; a CDN/protocol-relative .css is not one of ours.
  if (/^(?:[a-z]+:)?\/\//i.test(href)) return "";
  return href.endsWith(".css") ? href : "";
}

function attr(tag, name) {
  return tag.match(new RegExp(`\\b${name}=["']([^"']+)["']`, "i"))?.[1] || "";
}
