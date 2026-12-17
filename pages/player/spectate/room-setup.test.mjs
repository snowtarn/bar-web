import assert from "node:assert/strict";
import { test } from "node:test";
import { MAPS } from "../skirmish/maps.mjs";
import { MAX_TEAMS } from "./room-model.mjs";
import { openRoomAddress, roomSetupAddress, roomSetupOf } from "./room-setup.mjs";

const ROOM = "https://site.example/room";
const CHOICES = {
  faction: "cortex",
  map: MAPS[1].key,
  scenario: "none",
  teams: [
    { team: 0, ai: "barb-hard", faction: "armada" },
    { team: 1, ai: "simpleai", faction: "cortex" },
  ],
};

const back = (href) => roomSetupOf(new URL(href).searchParams);

test("Play's choices travel to the room page and are read back there", () => {
  assert.deepEqual(back(roomSetupAddress(ROOM, CHOICES, true)), {
    map: MAPS[1].name,
    faction: "Cortex",
    ais: [
      { ai: "barb-hard", ally: 0 },
      { ai: "simpleai", ally: 1 },
    ],
    open: true,
  });
});

test("a random faction is left to the room, a room only by link is not open", () => {
  const setup = back(roomSetupAddress(ROOM, { ...CHOICES, faction: "random" }, false));
  assert.equal(setup.faction, null);
  assert.equal(setup.open, false);
});

test("an address without a setup has none; a strange AI is dropped", () => {
  assert.equal(back(ROOM), null);
  assert.deepEqual(back(`${ROOM}?ai=barb-hard:x&ai=:1&ai=simpleai:99&ai=simpleai:2`).ais, [
    { ai: "simpleai", ally: 2 },
  ]);
});

test("an AI may join any team a lobby room has, and no other", () => {
  const last = MAX_TEAMS - 1;
  assert.deepEqual(back(`${ROOM}?ai=simpleai:${last}&ai=simpleai:${MAX_TEAMS}`).ais, [
    { ai: "simpleai", ally: last },
  ]);
});

test("a room started from Open games is open to anyone, and nothing else is set", () => {
  const address = openRoomAddress("https://bar.example/room");
  assert.equal(address, "https://bar.example/room?open=1");
  assert.deepEqual(roomSetupOf(new URL(address).searchParams), {
    map: null,
    faction: null,
    ais: [],
    open: true,
  });
});
