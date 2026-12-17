import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fieldsText, markdown } from "./catalogue-doc.mjs";

const DOC = new URL("../../docs/telemetry.md", import.meta.url);

test("docs/telemetry.md holds the catalogue's tables as generated", () => {
  const text = readFileSync(DOC, "utf8");
  assert.ok(
    text.includes(markdown()),
    "docs/telemetry.md is out of date: node pages/usage/catalogue-doc.mjs",
  );
});

test("an event's fields are listed with their types and choices", () => {
  assert.equal(fieldsText({}), "none");
  assert.equal(fieldsText({ ms: "int", kind: ["a", "b"] }), "ms (int), kind (a | b)");
});
