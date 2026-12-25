import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedEvent, EVENTS, fieldValue } from "./catalogue.mjs";

test("an event keeps the fields the catalogue names and drops the rest", () => {
  assert.deepEqual(checkedEvent("speed", { speed: 4, extra: "x" }), { name: "speed", speed: 4 });
});

test("a name or field the catalogue does not have is refused", () => {
  assert.equal(checkedEvent("who_is_this", {}), null);
  assert.equal(checkedEvent("toString", {}), null);
  assert.equal(checkedEvent("speed", {}), null);
  assert.equal(checkedEvent("panel", { item: "a player's name", open: true }), null);
});

test("an optional field may be left out", () => {
  assert.deepEqual(checkedEvent("chat", { action: "now" }), { name: "chat", action: "now" });
  assert.deepEqual(checkedEvent("chat", { action: "search", length: "4" }), {
    name: "chat",
    action: "search",
    length: 4,
  });
});

test("values from a control's attributes are read as their type", () => {
  assert.equal(fieldValue("int", "12"), 12);
  assert.equal(fieldValue("int", "1.5"), undefined);
  assert.equal(fieldValue("number", "1.5"), 1.5);
  assert.equal(fieldValue("number", ""), undefined);
  assert.equal(fieldValue("bool", "true"), true);
  assert.equal(fieldValue("bool", "0"), false);
  assert.equal(fieldValue("bool", "yes"), undefined);
});

test("words, replay ids, class names and signatures keep to their form", () => {
  assert.equal(fieldValue("word", "damage"), "damage");
  assert.equal(fieldValue("word", "Some Player"), undefined);
  assert.equal(
    fieldValue("replay", "cbb8086b6cc2a20ac6cf46905768f95d"),
    "cbb8086b6cc2a20ac6cf46905768f95d",
  );
  assert.equal(fieldValue("replay", "player"), undefined);
  assert.equal(fieldValue("class", "TypeError"), "TypeError");
  assert.equal(fieldValue("class", "not a class"), undefined);
  assert.equal(fieldValue("sig", "0a1b2c3d"), "0a1b2c3d");
  assert.equal(fieldValue("sig", "other"), "other");
  assert.equal(fieldValue("sig", "xyz"), undefined);
});

test("text is capped by its kind; only a stack and a log keep their lines", () => {
  assert.equal(fieldValue("text", "x".repeat(5000)).length, 1024);
  assert.equal(fieldValue("text?", "a\nb"), "a b");
  assert.equal(fieldValue("stack", "f (a.js:1:2)\ng (b.js:3:4)"), "f (a.js:1:2)\ng (b.js:3:4)");
  assert.equal(fieldValue("stack", "x".repeat(5000)).length, 4096);
  assert.equal(fieldValue("log", "a\u0000b\tc"), "ab\tc");
  assert.equal(fieldValue("path", "/a".repeat(100)).length, 120);
  assert.equal(fieldValue("text", ""), undefined);
});

test("no event has a field called name (the event's own key)", () => {
  for (const [name, { fields }] of Object.entries(EVENTS))
    assert.ok(!("name" in fields), `${name} has a field called name`);
});

// The endpoint's forms (bar-infra workers/site/src/otlp.mjs): a record that breaks them is dropped.
const EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,31}$/;

test("every event name and field key has the form the endpoint takes", () => {
  for (const [name, { fields }] of Object.entries(EVENTS)) {
    assert.match(name, EVENT_NAME);
    for (const key of Object.keys(fields)) {
      assert.match(key, FIELD_KEY, `${name}.${key}`);
      assert.ok(key !== "t" && key !== "e", `${name}.${key} is reserved`);
    }
  }
});

test("skirmish and online events carry coarse values only", () => {
  assert.deepEqual(checkedEvent("login", { ok: false, kept: true, reason: "full" }), {
    name: "login",
    ok: false,
    kept: true,
    reason: "full",
  });
  assert.equal(checkedEvent("login", { ok: false, kept: true, reason: "No user Ann" }), null);
  assert.ok(checkedEvent("battle", { action: "rejoin", result: "left", seconds: 4 }));
  assert.equal(checkedEvent("battle", { action: "watch", result: "ready" }), null);
  assert.equal(
    checkedEvent("battle", { action: "Some battle title", result: "ready", seconds: 1 }),
    null,
  );
  assert.equal(
    "user" in checkedEvent("login", { ok: true, kept: false, reason: "none", user: "someone" }),
    false,
  );
  assert.equal(
    checkedEvent("skirmish_start", { mode: "local", ai: "Some Player", side: "x" }),
    null,
  );
});
