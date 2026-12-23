import assert from "node:assert/strict";
import { test } from "node:test";
import { leadText, shareStarts } from "./share-starts.mjs";

const REPLAY = { first: 0, perSecond: 30 };

test("a link starts at the moment shown, or 5 or 10 seconds earlier", () => {
  assert.deepEqual(shareStarts(REPLAY, 3000), [
    { lead: 0, frame: 3000 },
    { lead: 5, frame: 2850 },
    { lead: 10, frame: 2700 },
  ]);
});

test("no link starts before the replay does", () => {
  const leads = (frame) => shareStarts(REPLAY, frame).map((start) => start.lead);
  assert.deepEqual(leads(0), [0]);
  assert.deepEqual(leads(150), [0, 5]);
});

test("each start says how much earlier it is", () => {
  assert.equal(leadText(0), "now");
  assert.equal(leadText(5), "5 s earlier");
});
