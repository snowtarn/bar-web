import assert from "node:assert/strict";
import { test } from "node:test";
import { STARTS, startFrame, withStart } from "./curated-starts.mjs";
import { parseTime } from "./link-time.mjs";

const ID = "a080276b860b872af88a61ed2b202138";
const PICKED = { [ID]: { t: "14:52", cam: "4608,1843,581,0.00,1.00" } };
const WATCH = `https://site.example/replays/watch/${ID}`;

test("a picked replay's link opens at its moment, with its camera", () => {
  assert.equal(
    withStart(WATCH, ID, PICKED),
    `${WATCH}?t=14%3A52&cam=4608%2C1843%2C581%2C0.00%2C1.00`,
  );
  assert.equal(startFrame(ID, PICKED), (14 * 60 + 52) * 30);
});

test("any other replay's link is as it was, and starts at the first frame", () => {
  const other = WATCH.replace(ID, "b".repeat(32));
  assert.equal(withStart(other, "b".repeat(32), PICKED), other);
  assert.equal(startFrame("b".repeat(32), PICKED), null);
});

test("every picked start names a replay, a time and a camera a share link takes", () => {
  for (const [id, { t, cam }] of Object.entries(STARTS)) {
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.notEqual(parseTime(t), null, `${id}: t=${t}`);
    assert.match(cam ?? "0,0,1", /^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){2,4}$/, `${id}: cam=${cam}`);
  }
});
