import assert from "node:assert/strict";
import { test } from "node:test";
import { isAfloat, tableModule, wakesOf } from "./write-wake-table.ts";

const unit = (movement: string, ...effects: string[]) => `return { a = {
  movementclass = "${movement}",
  explosiongenerators = { ${effects.map((effect) => `"custom:${effect}"`).join(", ")} },
} }`;

test("ships, submarines and hovercraft are afloat, bots and tanks are not", () => {
  const afloat = (movement: string) => isAfloat(unit(movement));
  assert.deepEqual(["BOAT4", "UBOAT4", "EPICSHIP", "HOVER3"].map(afloat), [true, true, true, true]);
  assert.deepEqual(["BOT3", "TANK3", "HABOT5"].map(afloat), [false, false, false]);
});

test("a ship's foam and bow splash come from the pieces its script names", () => {
  const script = "#define RB_WAKE_PIECE wake1\n#define RB_BOWSPLASH_PIECE wake2\n";
  assert.deepEqual(wakesOf(unit("BOAT4", "waterwake-medium", "bowsplash-small"), script), [
    ["waterwake-medium", "wake1", "steady"],
    ["bowsplash-small", "wake2", "bow"],
  ]);
});

test("a ship with a second wake piece leaves its foam from the two in turn", () => {
  const script = "#define RB_WAKE_PIECE wake\n#define RB_WAKE_PIECE2 engine\n";
  assert.deepEqual(wakesOf(unit("BOAT9", "waterwake-huge"), script), [
    ["waterwake-huge", "wake", "first"],
    ["waterwake-huge", "engine", "second"],
  ]);
});

test("a hovercraft leaves foam, spray and rings while it rests", () => {
  const effects = ["waterwake-small-hover", "bowsplash-small-hover", "hover-wake-tiny"];
  assert.deepEqual(wakesOf(unit("HOVER3", ...effects), ""), [
    ["waterwake-small-hover", "wake", "steady"],
    ["bowsplash-small-hover", "wake", "first"],
    ["hover-wake-tiny", "wake", "rest"],
  ]);
});

test("a submarine leaves none", () => {
  assert.deepEqual(wakesOf(unit("UBOAT4", "subwake"), "emit-sfx 1024 + 0 from wake;"), []);
});

test("the module names the commit and has one line a unit", () => {
  const text = tableModule([["armpt", [["waterwake-tiny", "ground", "steady"]]]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}armpt: \[\["waterwake-tiny","ground","steady"\]\],$/m);
});
