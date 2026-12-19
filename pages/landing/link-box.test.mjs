import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_NEEDS } from "../ui/engine-support.mjs";
import { linkAction, splitSearch } from "./link-box.mjs";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const LAPTOP = { coarse: false, memory64: true };
const PHONE = { coarse: true, memory64: true };

test("a replay the index has is watched enhanced, on any device", () => {
  const entries = [{ id: ID, enhanced: true }];
  const action = linkAction(`https://bar-rts.com/replays/${ID}`, entries, PHONE);
  assert.deepEqual(action.offer, ["watch"]);
  assert.equal(action.entry.id, ID);
});

const MIRRORED = { id: ID, playable: true };

test("a mirrored replay runs with the engine where the browser can, and can be requested", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP, true, MIRRORED).offer, ["engine", "request"]);
  assert.deepEqual(linkAction(ID, [], PHONE, true, MIRRORED).offer, ["engine", "request"]);
  const old = linkAction(ID, [], { ...PHONE, memory64: false }, true, MIRRORED);
  assert.deepEqual(old.offer, ["engine", "request"]);
  assert.equal(old.missing, ENGINE_NEEDS.memory64);
});

test("a replay the site does not mirror, or whose game files are not there yet, is absent", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP).offer, ["absent", "request"]);
  const unplayable = { ...MIRRORED, playable: false };
  assert.deepEqual(linkAction(ID, [], LAPTOP, true, unplayable).offer, ["absent", "request"]);
});

test("a site without engine replays offers only the request", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP, false).offer, ["request"]);
});

test("text without a replay id says so", () => {
  assert.match(linkAction("hello", [], LAPTOP).error, /not a BAR replay link/);
});

test("the search bar's text is a link when it holds a replay id, else a search", () => {
  const link = `https://bar-rts.com/replays/${ID}`;
  assert.deepEqual(splitSearch(` ${link} `), { q: "", link });
  assert.deepEqual(splitSearch(ID), { q: "", link: ID });
  assert.deepEqual(splitSearch(" Glade "), { q: "Glade", link: "" });
});
