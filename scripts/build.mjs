import { readFileSync, writeFileSync } from "node:fs";
import { versionHtml, bundleApp, embeddedBundle, dataPayload, embeddedData, cssPayload, embeddedCss, assetVersion, START, END, DATA_START, DATA_END, CSS_START, CSS_END } from "./bundle.mjs";
import { loadDataSync } from "../src/lib/node.mjs";

function replaceBlock(html, startMarker, endMarker, content) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(0, start + startMarker.length) + "\n    " + content + "\n    " + html.slice(end);
}

let html = readFileSync("index.html", "utf8");
const code = bundleApp();
const data = dataPayload();
const css = cssPayload();
const withCss = replaceBlock(html, CSS_START, CSS_END, css);
const withData = withCss && replaceBlock(withCss, DATA_START, DATA_END, data);
const withBoth = withData && replaceBlock(withData, START, END, `<script>${code}</script>`);
const version = assetVersion();
const shotIds = `,${loadDataSync().games.filter((game) => game.screenshot).map((game) => game.id).join(",")},`;
const versioned = withBoth && versionHtml(withBoth, version, shotIds);
if (!versioned || embeddedBundle(versioned) === null || embeddedData(versioned) === null || embeddedCss(versioned) === null) {
  console.error("index.html is missing the bundle, data or css markers");
  process.exit(1);
}
writeFileSync("index.html", versioned);
console.log("embedded " + code.length + " bytes of app code, " + data.length + " bytes of data and " + css.length + " bytes of css");
