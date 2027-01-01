import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedEvents, EVENTS_FORMAT, EVENTS_VERSION } from "./replay-events.mjs";

const file = (fields = {}) => ({ format: EVENTS_FORMAT, version: EVENTS_VERSION, ...fields });

test("lists that a file lacks are empty", () => {
  const events = checkedEvents(file());
  assert.deepEqual(events.lost, []);
  assert.deepEqual(events.stats, { frames: [], teams: [] });
});

test("another format or version is no file of events", () => {
  assert.equal(checkedEvents({ ...file(), version: 99 }), null);
  assert.equal(checkedEvents({ error: "gone" }), null);
  assert.equal(checkedEvents(null), null);
});

test("a row that names a unit the table lacks is left out", () => {
  const units = [["armcom", "Commander", 2700, "commander", 0]];
  const known = [90, 1, 0, 10, 10, null, null];
  const unknown = [95, 1, 7, 10, 10, null, null];
  assert.deepEqual(checkedEvents(file({ units, lost: [known, unknown] })).lost, [known]);
});

test("a credit is shown only with a name and a secure address", () => {
  const credit = (url) => checkedEvents(file({ credit: { name: "A", url } })).credit;
  assert.deepEqual(credit("https://a.example/"), { name: "A", url: "https://a.example/" });
  assert.equal(credit("javascript:alert(1)"), null);
});

test("a team with too few samples is left out", () => {
  const series = (n) => ({ metal: n, damage: n, killed: n, lost: n });
  const teams = [
    { team: 0, ...series([0, 1]) },
    { team: 1, ...series([0]) },
  ];
  const { stats } = checkedEvents(file({ stats: { frames: [0, 450], teams } }));
  assert.deepEqual(
    stats.teams.map((t) => t.team),
    [0],
  );
});
