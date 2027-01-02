import assert from "node:assert/strict";
import { test } from "node:test";
import { Refused } from "./command-queue.mjs";
import { commandsOn } from "./commands.mjs";
import { fakeGame } from "./fake-game.mjs";
import { checkedMessage } from "./messages.mjs";
import { TO_PLAYER } from "./protocol.mjs";

/** What the game was made to do by a message. */
function after(type, fields = {}) {
  const { ctx, done } = fakeGame();
  commandsOn(ctx)[type](checkedMessage(TO_PLAYER, { type, ...fields }));
  return { ctx, done };
}
const doneBy = (type, fields) => after(type, fields).done;
const refused = (type, fields) => assert.throws(() => after(type, fields), Refused);

test("play, pause and seek", () => {
  assert.deepEqual(doneBy("play"), [["play", 1, false]]);
  assert.deepEqual(doneBy("pause"), [["play", 1, true]]);
  assert.deepEqual(doneBy("seek", { seconds: 2 }), [["seek", 160]]);
});

test("messages right after one another keep what the ones before asked for", () => {
  const { ctx, done } = fakeGame();
  let now = 0;
  const commands = commandsOn(ctx, null, { clock: () => now });
  commands.pause();
  commands.speed({ speed: 100 });
  commands.play();
  now = 5000; // long taken by now, and the viewer chose another since
  ctx.wantedSpeed = 2;
  commands.pause();
  assert.deepEqual(done, [
    ["play", 1, true],
    ["play", 32, true],
    ["play", 32, false],
    ["play", 2, true],
  ]);
});

test("a player is followed by their number, if they have a camera", () => {
  assert.deepEqual(doneBy("follow", { player: 1 }), [["follow", 7]]);
  assert.deepEqual(doneBy("follow"), [["follow", null]]);
  refused("follow", { player: 0 });
  refused("follow", { player: 99 });
});

test("the fog is a side's that plays, or none", () => {
  assert.deepEqual(doneBy("fog", { side: 1 }), [["view", 1]]);
  assert.deepEqual(doneBy("fog"), [["view", -1]]);
  refused("fog", { side: 5 });
});

test("a toggled camera or fog goes by the interface's own toggle rule", () => {
  const toggle = true;
  assert.deepEqual(doneBy("follow", { player: 1, toggle }), [["toggle camera", 7]]);
  assert.deepEqual(doneBy("fog", { side: 1, toggle }), [["toggle fog", 1]]);
  assert.deepEqual(doneBy("fog", { toggle }), [["switch fog"]]);
});

test("the camera stays over the map, and keeps what is not said", () => {
  const { camera } = after("camera", { x: -5, z: 1e9 }).ctx.viewer;
  assert.deepEqual([camera.target[0], camera.target[2]], [0, 4096]);
  assert.deepEqual([camera.distance, camera.yaw], [900, 1]);
  assert.equal(after("camera", { x: 1, z: 1, distance: 1e9 }).ctx.viewer.camera.distance, 30_000);
});

test("the quality is one there is", () => {
  assert.deepEqual(doneBy("quality", { quality: "low" }), [["quality", "low"]]);
  refused("quality", { quality: "best" });
});

test("marks are put at their frame and place, with an icon that there is", () => {
  const [[, { groups, events }]] = doneBy("timeline", {
    groups: [{ id: "g", label: "Mine", icon: "nothing" }],
    events: [
      { id: "a", group: "g", seconds: 1, label: "Here", x: 1, z: 2 },
      { id: "b", group: "g", seconds: 2, label: "Nowhere", player: 1 },
    ],
  });
  assert.equal(groups[0].icon, null);
  assert.deepEqual(
    events.map(({ frame, team, place }) => ({ frame, team, place })),
    [
      { frame: 130, team: null, place: { x: 1, z: 2 } },
      { frame: 160, team: 1, place: null },
    ],
  );
});

test("a button with an unknown icon has a flag", () => {
  const button = { id: "a", label: "A", icon: "nothing", spot: "bar" };
  const [[, [made]]] = doneBy("buttons", { buttons: [button] });
  assert.equal(made.icon, "flag");
});

test("a marker has its time in frames, and a place or a unit", () => {
  const [[, [marker]]] = doneBy("markers", {
    markers: [{ id: "m", x: 1, z: 2, from: 1, to: 1e9, radius: 1e9 }],
  });
  const { place, unit, from, to, radius } = marker;
  assert.deepEqual(
    { place, unit, from, to, radius },
    { place: { x: 1, y: null, z: 2 }, unit: null, from: 130, to: 400, radius: 30_000 },
  );
  assert.deepEqual(doneBy("markers", { markers: [] }), [["markers", []]]);
  refused("markers", { markers: [{ id: "m", x: 1 }] });
});
