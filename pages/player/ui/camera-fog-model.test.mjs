import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buttonMovesCamera,
  CameraFog,
  followablePlayers,
  followPlayer,
  freeCamera,
  gestureMovesCamera,
  keyMovesCamera,
  NO_FOG,
  START,
  showFog,
  switchFog,
} from "./camera-fog-model.mjs";

// Players 0 and 1 in ally team 0, players 2 and 3 in ally team 1.
const allyTeamOf = (player) => (player < 4 ? Math.floor(player / 2) : undefined);
const state = (fog, follow) => ({ fog, follow });

test("following a player leaves the fog off when it is off", () => {
  assert.deepEqual(followPlayer(START, 2, allyTeamOf), state(NO_FOG, 2));
});

test("following a player moves another team's fog to the player's team", () => {
  assert.deepEqual(followPlayer(state(0, null), 2, allyTeamOf), state(1, 2));
});

test("following a player keeps the fog of the player's own team", () => {
  assert.deepEqual(followPlayer(state(1, 3), 2, allyTeamOf), state(1, 2));
});

test("a free camera keeps the fog", () => {
  assert.deepEqual(freeCamera(state(1, 2)), state(1, null));
});

test("another team's fog stops following", () => {
  assert.deepEqual(showFog(state(NO_FOG, 2), 0, allyTeamOf), state(0, null));
});

test("the followed player's team's fog keeps following", () => {
  assert.deepEqual(showFog(state(NO_FOG, 2), 1, allyTeamOf), state(1, 2));
});

test("turning the fog off keeps following", () => {
  assert.deepEqual(showFog(state(1, 2), NO_FOG, allyTeamOf), state(NO_FOG, 2));
});

test("the fog switch turns a team's fog off", () => {
  assert.deepEqual(switchFog(state(1, 2), allyTeamOf, 0), state(NO_FOG, 2));
});

test("the fog switch shows the followed player's team before the team in view", () => {
  assert.deepEqual(switchFog(state(NO_FOG, 2), allyTeamOf, 0), state(1, 2));
});

test("the fog switch shows the team in view when no one is followed", () => {
  assert.deepEqual(switchFog(START, allyTeamOf, 0), state(0, null));
});

test("the fog switch without a team in view changes nothing", () => {
  assert.deepEqual(switchFog(START, allyTeamOf, undefined), START);
});

test("a control again returns the whole state from before its first time", () => {
  const choices = new CameraFog();
  choices.set(state(0, null));
  choices.choose("camera:2", followPlayer(choices.state, 2, allyTeamOf));
  assert.deepEqual(choices.state, state(1, 2));
  assert.deepEqual(choices.choose("camera:2", state(9, 9)), { state: state(0, null), undo: true });
});

test("a control whose choice is already on (chosen elsewhere) turns it off; again: back", () => {
  const choices = new CameraFog();
  choices.set(state(NO_FOG, 2));
  const follow = followPlayer(choices.state, 2, allyTeamOf);
  choices.choose("camera:2", follow, freeCamera(choices.state));
  assert.deepEqual(choices.state, state(NO_FOG, null));
  choices.choose("camera:2", follow, freeCamera(choices.state));
  assert.deepEqual(choices.state, state(NO_FOG, 2));
});

test("another change in between forgets what a second tap would undo", () => {
  const choices = new CameraFog();
  choices.choose("fog:1", showFog(START, 1, allyTeamOf));
  choices.set(freeCamera(choices.state));
  assert.deepEqual(choices.choose("fog:1", state(1, null)).undo, false);
});

test("only players with camera samples can be followed", () => {
  const cameras = {
    players: [
      { player: 0, name: "a", team: 0 },
      { player: 1, name: "b", team: 1 },
    ],
    samples: { 0: [[0, 1, 2, 3, 0, 0]], 1: [] },
  };
  assert.deepEqual(
    followablePlayers(cameras).map((p) => p.name),
    ["a"],
  );
  assert.deepEqual(followablePlayers(null), []);
});

test("moving the camera stops following; selecting does not", () => {
  assert.deepEqual(["pan", "pinch", "doubletap", "tap", "box", "boxend"].map(gestureMovesCamera), [
    true,
    true,
    true,
    false,
    false,
    false,
  ]);
  assert.deepEqual([0, 1, 2].map(buttonMovesCamera), [false, true, true]);
  const cameraKeys = { panForward: ["w", "arrowup"], panLeft: ["a", "arrowleft"], zoomIn: ["+"] };
  assert.equal(keyMovesCamera("w"), false); // no camera
  assert.deepEqual(
    ["W", "ArrowLeft", "+", "m", " "].map((k) => keyMovesCamera(k, cameraKeys)),
    [true, true, true, false, false],
  );
});
