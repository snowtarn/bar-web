import assert from "node:assert/strict";
import { test } from "node:test";
import { createGameData, indexUnits } from "./game-data.mjs";

test("the unit definitions are indexed by their id", () => {
  const units = indexUnits({
    units: [
      { id: 3, name: "armpw" },
      { id: 9, name: "corak" },
    ],
  });
  assert.equal(units.get(9).name, "corak");
  assert.equal(units.size, 2);
});

// A data source that answers each request from `answers` (JSON text), or fails it.
const sourceOf = (answers) => ({
  request: async (request) => {
    if (!(request in answers)) throw new Error(`${request}: refused`);
    return JSON.stringify(answers[request]);
  },
});

test("the units and the spots are asked for once and given as promises", async () => {
  const data = createGameData(sourceOf({ units: { units: [{ id: 1 }] }, spots: { spots: [] } }));
  assert.equal((await data.units).get(1).id, 1);
  assert.deepEqual(await data.spots, { spots: [] });
  assert.equal(data.error, null);
});

test("each answer's size and time are kept", async () => {
  let clock = 0;
  const slow = {
    request: async (request) => {
      if (request === "spots") return new Promise(() => {}); // never answered
      clock += 40; // the engine takes 40 ms to answer the units
      return JSON.stringify({ units: [] });
    },
  };
  const data = createGameData(slow, { now: () => clock });
  await data.units;
  assert.deepEqual(data.stats.units, { chars: 12, ms: 40 });
});

test("a refused request is kept as the error and fails its promise", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const data = createGameData(sourceOf({ spots: { spots: [] } }));
    await assert.rejects(data.units, /units: refused/);
    assert.match(data.error.message, /units: refused/);
    assert.deepEqual(await data.spots, { spots: [] });
  } finally {
    console.error = quiet;
  }
});

test("another request is answered as JSON, outside the counted ones", async () => {
  const data = createGameData(
    sourceOf({ units: { units: [] }, spots: {}, "marks 0": { last: 0, marks: [] } }),
  );
  assert.deepEqual(await data.query("marks 0"), { last: 0, marks: [] });
  assert.equal("marks 0" in data.stats, false);
});

test("the units and the spots wait until the page is ready, other requests do not", async () => {
  const asked = [];
  const source = {
    request: async (request) => {
      asked.push(request);
      return JSON.stringify({ units: [] });
    },
  };
  let ready;
  const data = createGameData(source, { ready: new Promise((resolve) => (ready = resolve)) });
  await data.query("shields");
  assert.deepEqual(asked, ["shields"]);
  ready();
  await Promise.all([data.units, data.spots]);
  assert.deepEqual(asked, ["shields", "units", "spots"]);
});
