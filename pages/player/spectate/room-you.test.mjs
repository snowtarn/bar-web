import assert from "node:assert/strict";
import { test } from "node:test";
import { placeChoices, placeStatus } from "./room-you.mjs";

const ROOM = {
  me: "me",
  owner: false,
  settings: {},
  rects: [],
  members: [
    { name: "me", kind: "player", ally: 0 },
    { name: "amy", kind: "player", ally: 1 },
  ],
};

test("our place: each team shown, then watching", () => {
  assert.deepEqual(
    placeChoices(ROOM).map((c) => c.label),
    ["Team 1", "Team 2", "Watching"],
  );
});

test("a team asks to play on it, watching asks to watch", () => {
  assert.deepEqual(placeStatus("1"), { player: true, ally: 1 });
  assert.deepEqual(placeStatus("watch"), { player: false });
});
