import test from "node:test";
import assert from "node:assert/strict";
import { parseYaml, YamlError } from "../src/lib/yaml.mjs";

test("plain, quoted and flow values", () => {
  const parsed = parseYaml('name: Plain\nquoted: "a: b"\neditors: [michael, ada]\n');
  assert.equal(parsed.name, "Plain");
  assert.equal(parsed.quoted, "a: b");
  assert.deepEqual(parsed.editors, ["michael", "ada"]);
});

test("folded scalars join lines with spaces, literal ones keep newlines", () => {
  assert.equal(parseYaml("text: >\n  one\n  two\n").text, "one two");
  assert.equal(parseYaml("text: |\n  one\n  two\n").text, "one\ntwo");
});

test("compact sequences of mappings", () => {
  const parsed = parseYaml("- id: a\n  name: A\n- id: b\n  name: B\n");
  assert.deepEqual(parsed, [{ id: "a", name: "A" }, { id: "b", name: "B" }]);
});

test("comments are ignored, quoted hashes survive, trailing comments are allowed", () => {
  assert.equal(parseYaml('# leading\ncolor: "#ff3d7f"\n').color, "#ff3d7f");
  assert.equal(parseYaml('name: "x" # trailing\n').name, "x");
  assert.equal(parseYaml("name: a#b\n").name, "a#b");
});

test("a hash after a space inside a plain value is rejected", () => {
  assert.throws(() => parseYaml("name: a #b\n"), YamlError);
});

test("a value that is only a comment reads as null", () => {
  assert.equal(parseYaml("color: #ff3d7f\n").color, null);
  assert.equal(parseYaml("# just a comment\n"), null);
});

test("a mapping line without a space after the colon is rejected", () => {
  assert.throws(() => parseYaml("key:value\n"), YamlError);
});
