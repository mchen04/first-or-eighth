import { buildSync, transformSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { loadDataSync } from "../src/lib/node.mjs";

export const START = "<!--app:bundle:start-->";
export const END = "<!--app:bundle:end-->";
export const DATA_START = "<!--app:data:start-->";
export const DATA_END = "<!--app:data:end-->";
export const CSS_START = "<!--app:css:start-->";
export const CSS_END = "<!--app:css:end-->";
export const PRELOAD_START = "<!--app:preload:start-->";
export const PRELOAD_END = "<!--app:preload:end-->";
export const CSS_FILES = ["styles.css", "css/shell.css", "css/primitives.css", "css/library.css", "css/detail.css", "css/creators.css", "css/responsive.css"];

export function bundleApp() {
  const result = buildSync({
    entryPoints: ["src/app.js"],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2020"],
    charset: "utf8",
    write: false,
    logLevel: "silent"
  });
  return result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
}

export function embeddedBundle(html) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(start + START.length, end).trim();
}

export function dataScript(data, version = assetVersion()) {
  const json = JSON.stringify(data).replace(/<\/script/gi, "<\\/script");
  return `<script>window.__data=${json};window.__assetVersion="${version}"</script>`;
}

export function dataPayload() {
  return dataScript(loadDataSync());
}

let cachedVersion = null;

export function hashAssetEntries(entries) {
  const hash = createHash("sha256");
  for (const { name, bytes } of entries) hash.update(name).update(bytes);
  return hash.digest("hex").slice(0, 12);
}

export function assetVersion() {
  if (cachedVersion) return cachedVersion;
  const files = [
    ...readdirSync("assets").filter((name) => /\.(webp|png|svg)$/.test(name)).map((name) => "assets/" + name),
    ...readdirSync("assets/fonts").map((name) => "assets/fonts/" + name)
  ].sort();
  cachedVersion = hashAssetEntries(files.map((file) => ({ name: file, bytes: readFileSync(file) })));
  return cachedVersion;
}

export function versionHtml(html, version) {
  return html
    .replace(/(assets\/[^"'\s?]+)\?v=(?:__V__|[0-9a-f]{12})/g, (_, path) => `${path}?v=${version}`)
    .replace(/href="(assets\/fonts\/[^"?]+)(\?v=[0-9a-f]{12})?"/g, (_, path) => `href="${path}?v=${version}"`);
}

function libraryFirst(games) {
  return [...games].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name, undefined, { numeric: true }))[0];
}

function cardSrcset(base, version) {
  return [["400", 400], ["card", 640], ["800", 800], ["1080", 1080], ["detail", 1200]]
    .map(([suffix, width]) => `assets/${base}-${suffix}.webp?v=${version} ${width}w`)
    .join(", ");
}

export function preloadScript(data, version) {
  const first = libraryFirst(data.games);
  const front = first && first.screenshot ? first.id : null;
  const ids = `,${data.games.filter((game) => game.screenshot).map((game) => game.id).join(",")},`;
  const home = front ? `
    <script>
      if (!location.hash || location.hash === "#/" || location.hash === "#") {
        const home = document.createElement("link");
        home.rel = "preload";
        home.as = "image";
        home.href = "assets/${front}-detail.webp?v=${version}";
        home.setAttribute("imagesrcset", "${cardSrcset(front, version)}");
        home.setAttribute("imagesizes", "(max-width: 520px) calc(100vw - 32px), 360px");
        home.setAttribute("fetchpriority", "high");
        document.head.appendChild(home);
      }
    </script>` : "";
  const backdrop = front ? `
        const backdrop = document.createElement("link");
        backdrop.rel = "preload";
        backdrop.as = "image";
        backdrop.href = \`assets/${front}-detail.webp?v=${version}\`;
        backdrop.setAttribute("imagesrcset", \`${cardSrcset(front, version)}\`);
        backdrop.setAttribute("imagesizes", "(max-width: 520px) calc(100vw - 32px), 360px");
        document.head.appendChild(backdrop);` : "";
  return `${home}
    <script>
      const deepLink = /^#\\/game\\/([a-z0-9-]+)$/.exec(location.hash);
      if (deepLink && "${ids}".includes("," + deepLink[1] + ",")) {
        const preload = document.createElement("link");
        preload.rel = "preload";
        preload.as = "image";
        preload.href = \`assets/\${deepLink[1]}-detail.webp?v=${version}\`;
        preload.setAttribute("imagesrcset", \`assets/\${deepLink[1]}-400.webp?v=${version} 400w, assets/\${deepLink[1]}-card.webp?v=${version} 640w, assets/\${deepLink[1]}-detail.webp?v=${version} 1200w\`);
        preload.setAttribute("imagesizes", "(max-width: 840px) 100vw, 720px");
        preload.setAttribute("fetchpriority", "high");
        document.head.appendChild(preload);${backdrop}
      }
    </script>`.trim();
}

export function preloadPayload() {
  return preloadScript(loadDataSync(), assetVersion());
}

export function embeddedPreload(html) {
  const start = html.indexOf(PRELOAD_START);
  const end = html.indexOf(PRELOAD_END);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(start + PRELOAD_START.length, end).trim();
}

export function embeddedData(html) {
  const start = html.indexOf(DATA_START);
  const end = html.indexOf(DATA_END);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(start + DATA_START.length, end).trim();
}

export function cssPayload() {
  const version = assetVersion();
  const source = CSS_FILES.map((file) => readFileSync(file, "utf8"))
    .join("\n")
    .replace(/url\((["']?)(assets\/fonts\/[^"')]+)\1\)/g, (_, quote, path) => `url(${quote}${path}?v=${version}${quote})`);
  const css = transformSync(source, { loader: "css", minify: true }).code.replace(/<\/style/gi, "<\\/style");
  return `<style>\n${css}\n</style>`;
}

export function embeddedCss(html) {
  const start = html.indexOf(CSS_START);
  const end = html.indexOf(CSS_END);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(start + CSS_START.length, end).trim();
}
