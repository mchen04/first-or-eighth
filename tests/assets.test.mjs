import test from "node:test";
import assert from "node:assert/strict";
import { hashAssetEntries } from "../scripts/bundle.mjs";

const files = [
  { name: "assets/a.webp", bytes: Buffer.from("aaa") },
  { name: "assets/fonts/b.woff2", bytes: Buffer.from("bbb") }
];

test("changing any byte changes the digest", () => {
  const changed = [{ ...files[0], bytes: Buffer.from("aab") }, files[1]];
  assert.notEqual(hashAssetEntries(files), hashAssetEntries(changed));
});

test("adding or renaming a file changes the digest", () => {
  const added = [...files, { name: "assets/c.png", bytes: Buffer.from("ccc") }];
  assert.notEqual(hashAssetEntries(files), hashAssetEntries(added));
  const renamed = [{ ...files[0], name: "assets/z.webp" }, files[1]];
  assert.notEqual(hashAssetEntries(files), hashAssetEntries(renamed));
});
