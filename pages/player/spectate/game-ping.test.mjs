import assert from "node:assert/strict";
import test from "node:test";
import { pingOf, viaOfSocket } from "./game-ping.mjs";

const player = (name, ping, active = true) => ({ name, ping, active });

test("the engine's ping of this client is its own row's, while connected", () => {
  const players = [player("other", 300), player("me", 80), player("gone", 900, false)];
  assert.equal(pingOf(players, "me"), 80);
  assert.equal(pingOf(players, "gone"), null);
  assert.equal(pingOf(players, "nobody"), null);
  assert.equal(pingOf(null, "me"), null);
});

test("a game's datagrams go through a room's socket, the hosted relay or one's own", () => {
  assert.equal(viaOfSocket("wss://bar.snowtarn.dev/rooms/abcdefghijklmnop/game?token=t"), "room");
  assert.equal(viaOfSocket("wss://bar-relay.snowtarn.dev/game?host=1.2.3.4&port=8452"), "relay");
  assert.equal(viaOfSocket("ws://127.0.0.1:8080/game?host=1.2.3.4&port=8452"), "own_relay");
});
