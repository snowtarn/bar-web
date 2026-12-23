import assert from "node:assert/strict";
import { test } from "node:test";
import { antiNukeCover, defenceClasses } from "./defence-classes.mjs";

test("a defence has the classes of BAR's list, one per weapon", () => {
  assert.deepEqual(defenceClasses("armllt"), ["ground"]);
  assert.deepEqual(defenceClasses("legrampart"), ["nuke", "ground"]);
});

test("BAR's newer defences are listed", () => {
  assert.deepEqual(defenceClasses("corobligator"), ["ground", "ground"]);
  assert.deepEqual(defenceClasses("legperdition"), ["ground"]);
  assert.deepEqual(defenceClasses("cormwall"), ["ground"]);
});

test("a scavenger copy has its original's classes", () => {
  assert.deepEqual(defenceClasses("corfmd_scav"), ["nuke"]);
});

test("a unit not in the list has none", () => {
  assert.deepEqual(defenceClasses("armpw"), []);
  assert.deepEqual(defenceClasses("constructor"), []);
});

test("an anti-nuke's cover is BAR's, a scavenger copy's too; other units cover nothing", () => {
  assert.equal(antiNukeCover("armamd"), 2000);
  assert.equal(antiNukeCover("cormabm_scav"), 1750);
  assert.equal(antiNukeCover("armllt"), 0);
});
