import assert from "node:assert/strict";
import { test } from "node:test";
import { hostLobby } from "./link-lobby.mjs";
import { aloneWith, applySetup, nameOf } from "./link-page.mjs";

const storageOf = (kept = {}) => ({
  items: { ...kept },
  getItem(key) {
    return this.items[key] ?? null;
  },
  setItem(key, value) {
    this.items[key] = value;
  },
});

test("in a room at once: by the name this browser remembers", () => {
  assert.equal(nameOf(storageOf({ "bar-online.link-name": "Jo" })), "Jo");
});

test("without one, a random name, remembered for the next room", () => {
  const storage = storageOf();
  const name = nameOf(storage, () => 0.5);
  assert.equal(name, "Player5500");
  assert.equal(nameOf(storage), name);
});

// A host's room with no friends: its socket takes what it is sent.
function hostRoom() {
  const sent = [];
  const open = () => ({ send: (text) => sent.push(JSON.parse(text)), close() {} });
  const timers = { every: () => 1, stopEvery() {} };
  const lobby = hostLobby({
    open,
    id: "r1",
    name: "Jo",
    ais: ["simpleai", "barb-hard"],
    onStart() {},
    ...timers,
  });
  return { lobby, sent };
}

test("Play's setup makes the room: its map, our faction, its AIs, listed when open", async () => {
  const { lobby, sent } = hostRoom();
  const ais = [
    { ai: "barb-hard", ally: 1 },
    { ai: "Robot", ally: 1 },
  ];
  await applySetup(lobby, { map: "Altair_Crossing_V4.1", faction: "Legion", ais, open: true });
  const room = lobby.room();
  assert.equal(room.map, "Altair_Crossing_V4.1");
  assert.equal(room.members.find((m) => m.name === "Jo").faction, "Legion");
  assert.deepEqual(
    room.members.filter((m) => m.kind === "ai").map((m) => [m.name, m.ally]),
    [["BARb1", 1]],
  );
  assert.ok(lobby.listed());
  assert.ok(sent.some((m) => m.type === "list"));
});

// A host's lobby with `others` people besides it, and what Only me did.
function alone(others, answer) {
  const asked = [];
  const left = [];
  const members = [
    { name: "host", kind: "player" },
    ...others.map((name) => ({ name, kind: "player" })),
  ];
  const lobby = { room: () => ({ me: "host", members }), state: () => "the state" };
  const run = aloneWith(lobby, {
    confirm: (text) => asked.push(text) && answer,
    onAlone: (state) => left.push(state),
  });
  return { done: run(), asked, left };
}

test("Only me goes back to Play with the room's state, asking first when friends are in", () => {
  assert.deepEqual(alone([], false), { done: true, asked: [], left: ["the state"] });
  const kept = alone(["amy"], false);
  assert.deepEqual(kept, {
    done: false,
    asked: ["Close the room? The friend in it leaves."],
    left: [],
  });
  assert.deepEqual(alone(["amy", "bob"], true).left, ["the state"]);
});
