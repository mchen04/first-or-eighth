import test from "node:test";
import assert from "node:assert/strict";
import { dataScript } from "../scripts/bundle.mjs";

test("the embedded data round-trips through the script", () => {
  const data = { creators: { a: { name: "A" } }, games: [{ id: "x", tagline: "t" }] };
  const out = dataScript(data, "abc123abc123");
  assert.ok(out.startsWith("<script>"));
  assert.ok(out.endsWith(`;window.__assetVersion="abc123abc123"</script>`));
  const json = out.slice(out.indexOf("window.__data=") + 14, out.lastIndexOf(";window.__assetVersion"));
  assert.deepEqual(JSON.parse(json), data);
});

test("a closing script tag inside content cannot break out", () => {
  const data = { games: [{ id: "x", description: "before </script><script>alert(1)</script> after" }] };
  const out = dataScript(data, "v");
  const body = out.slice(out.indexOf("<script>") + 8, out.lastIndexOf("</script>"));
  assert.ok(!body.includes("</script>"), "raw closing tag must not survive inside the payload");
  assert.ok(body.includes("<\\/script>"), "the closing tag is escaped for the HTML parser");
  const json = body.slice(body.indexOf("window.__data=") + 14, body.indexOf(";window.__assetVersion"));
  assert.match(JSON.parse(json).games[0].description, /<\/script><script>alert\(1\)<\/script>/);
});

test("the escaping is case-insensitive", () => {
  const out = dataScript({ x: "</ScRiPt>" }, "v");
  const body = out.slice(out.indexOf("<script>") + 8, out.lastIndexOf("</script>"));
  assert.ok(!/<\/script/i.test(body));
});
