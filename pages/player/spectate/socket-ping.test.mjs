import assert from "node:assert/strict";
import test from "node:test";
import { PING, PONG, socketPings } from "./socket-ping.mjs";

function pinged() {
  const sent = [];
  const trips = [];
  const clock = { now: 0, tick: null, soon: [] };
  const socket = {
    readyState: 1,
    send: (text) => sent.push(text),
    addEventListener: (_, opened) => (clock.open = opened),
  };
  const pings = socketPings(socket, (ms) => trips.push(ms), {
    every: (fn) => {
      clock.tick = fn;
      return 1;
    },
    stopEvery: () => {},
    later: (fn) => clock.soon.push(fn),
    now: () => clock.now,
  });
  return { sent, clock, trips, pings };
}

test("a ping's pong is timed, and a pong is no room message", () => {
  const { sent, clock, trips, pings } = pinged();
  clock.tick();
  clock.now = 45;
  assert.equal(pings.pong(PONG), true);
  assert.equal(pings.pong('{"type":"state"}'), false);
  assert.deepEqual(sent, [PING]);
  assert.deepEqual(trips, [45]);
});

test("one ping is out at a time", () => {
  const { sent, clock } = pinged();
  clock.tick();
  clock.tick();
  assert.deepEqual(sent, [PING]);
});

test("three pings go out early, the first as the socket opens", () => {
  const { sent, clock, pings } = pinged();
  clock.open();
  pings.pong(PONG);
  while (clock.soon.length > 0) {
    clock.soon.shift()();
    pings.pong(PONG);
  }
  assert.equal(sent.length, 3);
});
