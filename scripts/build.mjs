import { readFileSync, writeFileSync } from "node:fs";
import { versionHtml, bundleApp, embeddedBundle, dataPayload, embeddedData, cssPayload, embeddedCss, preloadPayload, embeddedPreload, assetVersion, START, END, DATA_START, DATA_END, CSS_START, CSS_END, PRELOAD_START, PRELOAD_END } from "./bundle.mjs";
import { loadDataSync } from "../src/lib/node.mjs";
import { validateData } from "../src/lib/data.mjs";

function replaceBlock(html, startMarker, endMarker, content) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(0, start + startMarker.length) + "\n    " + content + "\n    " + html.slice(end);
}

const errors = validateData(loadDataSync());
if (errors.length) {
  console.error(`Refusing to build: game data has ${errors.length} validation error(s):\n- ${errors.join("\n- ")}`);
  process.exit(1);
}

const html = readFileSync("index.html", "utf8");
const code = bundleApp();
const data = dataPayload();
const css = cssPayload();
const withCss = replaceBlock(html, CSS_START, CSS_END, css);
const withPreload = withCss && replaceBlock(withCss, PRELOAD_START, PRELOAD_END, preloadPayload());
const withData = withPreload && replaceBlock(withPreload, DATA_START, DATA_END, data);
const withBoth = withData && replaceBlock(withData, START, END, `<script>${code}</script>`);
const versioned = withBoth && versionHtml(withBoth, assetVersion());
if (!versioned || embeddedBundle(versioned) === null || embeddedData(versioned) === null || embeddedCss(versioned) === null || embeddedPreload(versioned) === null) {
  console.error("index.html is missing the bundle, data, css or preload markers");
  process.exit(1);
}
writeFileSync("index.html", versioned);
console.log("embedded " + code.length + " bytes of app code, " + data.length + " bytes of data and " + css.length + " bytes of css");
