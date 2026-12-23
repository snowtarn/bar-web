import assert from "node:assert/strict";
import { test } from "node:test";
import { rangeSettings } from "./range-settings.mjs";

function memory() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

const settings = (query = "", storage = memory()) =>
  rangeSettings({ params: new URLSearchParams(query), storage });

test("the defaults are BAR's: enemy defences on, own defences off, metal values on", () => {
  const s = settings();
  assert.deepEqual(
    [
      "attackrange",
      "defencerange",
      "allydefence",
      "sensorrange",
      "metalspots",
      "metalvalues",
      "sensorcover",
      "reclaimfields",
      "coverageview",
    ].map(s.isOn),
    [true, true, false, true, true, true, true, true, false],
  );
});

const replay = (query = "", storage = memory()) =>
  rangeSettings({ params: new URLSearchParams(query), storage, replay: true });

test("the replay viewer starts without metal spots and reclaim fields, the games with them", () => {
  for (const name of ["metalspots", "reclaimfields"]) {
    assert.equal(replay().isOn(name), false);
    assert.equal(settings().isOn(name), true);
  }
});

test("the replay viewer remembers its metal spots apart from the games", () => {
  const storage = memory();
  settings("", storage).set("metalspots", true);
  assert.equal(replay("", storage).isOn("metalspots"), false);
  replay("", storage).set("metalspots", true);
  assert.equal(replay("", storage).isOn("metalspots"), true);
  assert.equal(replay("metalspots=0", storage).isOn("metalspots"), false);
});

test("the address overrides the default", () => {
  assert.equal(settings("attackrange=0").isOn("attackrange"), false);
  assert.equal(settings("allydefence=1").isOn("allydefence"), true);
});

test("a choice is remembered and told to the listeners", () => {
  const storage = memory();
  const told = [];
  const s = settings("", storage);
  s.onChange((name, on) => told.push([name, on]));
  s.set("allydefence", true);
  assert.deepEqual(told, [["allydefence", true]]);
  assert.equal(settings("", storage).isOn("allydefence"), true);
});

test("the coverage view is not remembered", () => {
  const storage = memory();
  settings("", storage).set("coverageview", true);
  assert.equal(settings("", storage).isOn("coverageview"), false);
  assert.equal(settings("coverageview=1", storage).isOn("coverageview"), true);
});

test("an unknown toggle is an error", () => {
  assert.throws(() => settings().set("nonsense", true), /no range setting/);
});

const SELECTED_RANGES = ["attackrange", "sensorrange", "defencerange", "sensorcover"];

test("with nothing remembered, every range of the selected units is on", () => {
  assert.deepEqual(SELECTED_RANGES.map(settings().isOn), [true, true, true, true]);
});

test("reset forgets the remembered choices and tells the listeners what changed", () => {
  const storage = memory();
  const s = settings("", storage);
  s.set("attackrange", false);
  s.set("allydefence", true);
  const told = [];
  s.onChange((name, on) => told.push([name, on]));
  s.reset();
  assert.deepEqual(told, [
    ["attackrange", true],
    ["allydefence", false],
  ]);
  assert.equal(storage.getItem("bar-web.attackrange"), null);
  assert.equal(settings("", storage).isOn("attackrange"), true);
});

test("sensor opacity and defence kinds start neutral, are set, and reset", () => {
  const s = settings();
  assert.deepEqual([s.opacity("radar"), s.defenceKind("ally", "air")], [1, true]);
  s.setOpacity("radar", 0.5);
  s.setDefenceKind("ally", "air", false);
  assert.deepEqual([s.opacity("radar"), s.defenceKind("ally", "air")], [0.5, false]);
  assert.equal(s.defenceKind("enemy", "air"), true);
  s.reset();
  assert.deepEqual([s.opacity("radar"), s.defenceKind("ally", "air")], [1, true]);
});

test("metal values are on although an earlier version stored them off", () => {
  const storage = memory();
  storage.setItem("bar-web.metalvalues", "0");
  assert.equal(settings("", storage).isOn("metalvalues"), true);
  const s = settings("", storage);
  s.set("metalvalues", false);
  assert.equal(settings("", storage).isOn("metalvalues"), false);
  assert.equal(settings("metalvalues=1", storage).isOn("metalvalues"), true);
});

test("the selected units' and defences' rings are on although a quit stored them off before", () => {
  const storage = memory();
  for (const name of ["attackrange", "sensorrange", "defencerange"]) {
    storage.setItem(`bar-web.${name}`, "0");
    assert.equal(settings("", storage).isOn(name), true, name);
  }
  const s = settings("", storage);
  s.set("attackrange", false);
  assert.equal(settings("", storage).isOn("attackrange"), false, "a choice made now is kept");
});
