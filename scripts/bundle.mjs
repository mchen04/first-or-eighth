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

export function versionHtml(html, version, shotIds) {
  return html
    .replace(/(assets\/[^"'\s?]+)\?v=(?:__V__|[0-9a-f]{12})/g, (_, path) => `${path}?v=${version}`)
    .replace(/href="(assets\/fonts\/[^"?]+)(\?v=[0-9a-f]{12})?"/g, (_, path) => `href="${path}?v=${version}"`)
    .replace(/__IDS__/g, shotIds);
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
