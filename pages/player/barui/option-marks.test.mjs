import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDIT } from "./option-audit.mjs";
import { markedKeys } from "./option-marks.mjs";

const row = (name, status) => ({ id: name, tab: "gfx", name, status, note: "", effort: "" });

test("rows that do nothing are marked, those that act are not", () => {
  const audit = [row("a", "page"), row("b", "none"), row("c", "bar"), row("d", "later")];
  assert.deepEqual(markedKeys(audit), ["b", "d"]);
});

test("the audit gives every row a known status and a translation key", () => {
  const statuses = new Set(["page", "bar", "unknown", "later", "none"]);
  for (const r of AUDIT) {
    assert.ok(statuses.has(r.status), r.id);
    assert.match(r.name, /^\w+(\.\w+)+$/, r.id);
    assert.equal(r.status === "later", r.effort !== "", `${r.id}: effort only for later`);
  }
  assert.equal(new Set(AUDIT.map((r) => r.id)).size, AUDIT.length, "no row twice");
});
