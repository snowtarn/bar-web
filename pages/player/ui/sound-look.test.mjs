import assert from "node:assert/strict";
import { test } from "node:test";
import { soundLook } from "./sound-look.mjs";

test("sound on shows the speaker; off and not started yet show it crossed out", () => {
  assert.equal(soundLook({ muted: false, silent: false }).icon, "sound");
  assert.equal(soundLook({ muted: true, silent: true }).icon, "muted");
  assert.equal(soundLook({ muted: false, silent: true }).icon, "muted");
});

test("the button says what a tap does", () => {
  assert.match(soundLook({ muted: true, silent: true }).title, /off \(tap for on\)/);
  assert.match(soundLook({ muted: false, silent: true }).title, /first tap/);
  assert.match(soundLook({ muted: false, silent: false }).title, /on \(tap for off\)/);
});

test("a sound that is on and cannot be heard says why, as a warning", () => {
  const look = soundLook({ muted: false, silent: true, problem: "no-events" });
  assert.equal(look.problem, true);
  assert.match(look.title, /No sound arrives/);
});
