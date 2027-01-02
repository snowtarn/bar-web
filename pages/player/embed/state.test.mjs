import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeGame } from "./fake-game.mjs";
import { checkedMessage } from "./messages.mjs";
import { FROM_PLAYER, TOPICS } from "./protocol.mjs";
import { frameOf, momentKey, StateTeller, stateOf } from "./state.mjs";

const playersIn = (topic, ctx) => stateOf(topic, ctx).players.map((p) => p.player);

test("every topic is as the protocol says", () => {
  const { ctx } = fakeGame();
  for (const topic of TOPICS) {
    const state = { type: topic, ...stateOf(topic, ctx) };
    assert.partialDeepStrictEqual(checkedMessage(FROM_PLAYER, state), state);
  }
});

test("the time is in seconds from the recording's start", () => {
  const { ctx } = fakeGame();
  ctx.transport.now.frame = 145;
  const { seconds, length, ended } = stateOf("time", ctx);
  assert.deepEqual({ seconds, length, ended }, { seconds: 1.5, length: 10, ended: false });
  assert.equal(frameOf(ctx.transport, 1.5), 145);
  assert.equal(frameOf(ctx.transport, -9), 100);
  assert.equal(frameOf(ctx.transport, 1e300), 400);
});

test("a player has a name, a colour, a side, and perhaps a camera", () => {
  const { ctx } = fakeGame();
  assert.deepEqual(stateOf("players", ctx).players[1], {
    player: 1,
    side: 1,
    name: "Bob",
    colour: "#ff8000",
    out: false,
    camera: true,
    startName: "Bobby",
  });
});

test("the economy is everybody's who still plays", () => {
  assert.deepEqual(playersIn("economy", fakeGame().ctx), [0, 1, 2]);
  assert.deepEqual(playersIn("economy", fakeGame({ carolOut: true }).ctx), [0, 1]);
});

test("with a side's fog the other side's economy is not told", () => {
  const { ctx } = fakeGame();
  ctx.wantedView = 1;
  assert.deepEqual(playersIn("economy", ctx), [1, 2]);
  assert.equal(stateOf("view", ctx).side, 1);
});

test("the wind and every side's commanders are told", () => {
  assert.deepEqual(stateOf("game", fakeGame().ctx), {
    wind: 12.3,
    commanders: 3,
    sides: [
      { side: 0, commanders: 1 },
      { side: 1, commanders: 2 },
    ],
  });
});

test("with a side's fog its own commanders are told, and how many there are in all", () => {
  const { ctx } = fakeGame();
  ctx.wantedView = 1;
  const { commanders, sides } = stateOf("game", ctx);
  assert.deepEqual({ commanders, sides }, { commanders: 3, sides: [{ side: 1, commanders: 2 }] });
});

test("what a recording does not have of the game is null", () => {
  const { ctx } = fakeGame();
  Object.assign(ctx, { windKnown: false, viewer: null });
  assert.deepEqual(stateOf("game", ctx), { wind: null, commanders: null, sides: [] });
});

test("who is followed is told by the player's number", () => {
  const { ctx } = fakeGame();
  assert.equal(stateOf("view", ctx).player, null);
  ctx.followed = 7;
  assert.equal(stateOf("view", ctx).player, 1);
});

test("the moment gone to is told until the viewer goes elsewhere", () => {
  const { ctx } = fakeGame();
  const moment = () => stateOf("time", ctx).moment;
  ctx.seekToggle.choose(momentKey("raid"), 100);
  assert.equal(moment(), "raid");
  ctx.seekToggle.choose("chat:4", 100);
  assert.equal(moment(), null);
});

test("the winner is told at the last moment and not before", () => {
  const { ctx } = fakeGame();
  const winner = () => stateOf("time", ctx).winner;
  ctx.stats.teams.push({ team: 0, allyTeam: 0, name: "Alice" });
  ctx.stats.events.push({ frame: 300, kind: "ally-eliminated", allyTeam: 1 });
  ctx.transport.now.frame = 399;
  assert.equal(winner(), null);
  ctx.transport.now.frame = 400;
  assert.equal(winner(), 0);
});

function teller() {
  const { ctx } = fakeGame();
  const said = [];
  return { ctx, said, teller: new StateTeller(ctx, (name) => said.push(name)) };
}

test("a topic is told at once, and then when it changed", () => {
  const { ctx, said, teller: t } = teller();
  t.follow(["time", "view", "nothing"]);
  t.tell();
  ctx.transport.now.frame = 200;
  t.tell();
  assert.deepEqual(said, ["time", "view", "time"]);
});

test("the end is told once each time it is reached", () => {
  const { ctx, said, teller: t } = teller();
  for (const frame of [400, 400, 200, 400]) {
    ctx.transport.now.frame = frame;
    t.tell();
  }
  assert.deepEqual(said, ["ended", "ended"]);
});
