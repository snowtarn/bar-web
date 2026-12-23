import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoom, friendJoined, startedGame } from "./link-room.mjs";
import {
  begunGame,
  endedGame,
  MAX_WATCHERS,
  watchedState,
  watcherIn,
  watcherOut,
  watchListing,
  watchOffer,
} from "./room-watch.mjs";

const friend = (state, peer) => state.members.find((m) => m.peer === peer);
const offerTo = (state, peer) => watchOffer(state, friend(state, peer));

// host against amy, and `watchers` more who came during the game
function runningGame(watchers = 1) {
  const room = friendJoined(createRoom("r1", "host"), 1, "amy");
  let state = begunGame(startedGame(room));
  for (let n = 0; n < watchers; n++) state = friendJoined(state, 2 + n, `eve${n}`);
  return state;
}

const letIn = (state, peer) => watcherIn(state, peer, ["host", "amy"]).state;

test("who comes during a game may watch it, its players not", () => {
  const state = runningGame();
  assert.equal(friend(state, 2).kind, "spectator");
  assert.deepEqual(offerTo(state, 2), { watchable: true });
  assert.deepEqual(offerTo(state, 1), {});
  assert.deepEqual(watchListing(state), { watch: true });
});

test("nobody watches before the first frame, after the end, or where the host lets nobody", () => {
  const state = runningGame();
  for (const closed of [{ ...state, begun: false }, { ...state, watch: false }, endedGame(state)]) {
    assert.deepEqual(offerTo(closed, 2), {});
    assert.deepEqual(watchListing(closed), {});
    assert.equal(watcherIn(closed, 2, []), null);
  }
});

test("a watcher gets a name the game does not know yet, also when they come back", () => {
  const state = friendJoined(runningGame(0), 2, "eve");
  const first = watcherIn(state, 2, ["host", "amy"]);
  assert.deepEqual([first.name, first.shown], ["eve", "~eve"]);
  assert.equal(friend(first.state, 2).watching, true);
  const back = watcherIn(watcherOut(first.state, 2), 2, ["host", "amy", "eve"]);
  assert.deepEqual([back.name, back.shown], ["eve_2", "~eve_2"]);
});

test("a game takes a few watchers, and another one once somebody stops", () => {
  let state = runningGame(MAX_WATCHERS + 1);
  const last = 2 + MAX_WATCHERS;
  for (let peer = 2; peer < last; peer++) state = letIn(state, peer);
  assert.deepEqual(offerTo(state, last), { watchFull: true });
  assert.equal(watcherIn(state, last, []), null);
  assert.deepEqual(offerTo(state, 2), { watchable: true }, "a watcher whose view failed");
  assert.deepEqual(offerTo(watcherOut(state, 2), last), { watchable: true });
});

test("the viewer sees its own game end, not the room's next one", () => {
  const state = runningGame();
  const phase = (room) => watchedState(room, 1).phase;
  assert.equal(phase(state), "ready");
  assert.equal(phase(endedGame(state)), "idle");
  assert.equal(phase(startedGame(endedGame(state))), "idle");
});
