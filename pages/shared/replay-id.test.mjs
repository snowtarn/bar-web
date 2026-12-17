import assert from "node:assert/strict";
import { test } from "node:test";
import { isReplayId, replayId, replayIdInPath } from "./replay-id.mjs";

const ID = "d2110b6be48b6517a62afeaa948f0925";

test("the id comes from a replay link, a link with a query, or the id itself", () => {
  assert.equal(replayId(`https://bar-rts.com/replays/${ID}`), ID);
  assert.equal(replayId(`https://www.beyondallreason.info/replays?gameId=${ID}`), ID);
  assert.equal(replayId(` ${ID.toUpperCase()} `), ID);
});

test("text without a 32-digit id is refused", () => {
  assert.throws(() => replayId("https://bar-rts.com/replays/"), /not a BAR replay link/);
  assert.throws(() => replayId(`${ID}0`), /not a BAR replay link/);
});

test("a page's path ends with the replay's id", () => {
  assert.equal(replayIdInPath(`/replays/watch/${"ab".repeat(16)}`), "ab".repeat(16));
  assert.equal(replayIdInPath(`/replays/engine/${"ab".repeat(16)}/`), "ab".repeat(16));
  assert.equal(replayIdInPath("/replays/watch"), null);
  assert.equal(replayIdInPath(`/replays/${"AB".repeat(16)}/watch`), null);
});

test("an id is 32 lower-case hex digits, and nothing else", () => {
  assert.equal(isReplayId(ID), true);
  for (const value of [ID.toUpperCase(), `${ID}0`, ID.slice(1), 42, undefined])
    assert.equal(isReplayId(value), false, String(value));
});
