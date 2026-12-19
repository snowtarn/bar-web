import assert from "node:assert/strict";
import test from "node:test";
import { PingSamples } from "../../usage/ping-summary.mjs";
import { PING, PONG, socketPings } from "./socket-ping.mjs";

function pinged() {
  const sent = [];
  const socket = { readyState: 1, send: (text) => sent.push(text) };
  const clock = { now: 0, tick: null };
  const samples = new PingSamples();
  const pings = socketPings(socket, samples, {
    every: (fn) => {
      clock.tick = fn;
      return 1;
    },
    stopEvery: () => {},
    now: () => clock.now,
  });
  return { sent, clock, samples, pings };
}

test("a ping's pong is timed, and a pong is no room message", () => {
  const { sent, clock, samples, pings } = pinged();
  clock.tick();
  clock.now = 45;
  assert.equal(pings.pong(PONG), true);
  assert.equal(pings.pong('{"type":"state"}'), false);
  assert.deepEqual(sent, [PING]);
  assert.equal(samples.take().median_ms, 45);
});

test("one ping is out at a time", () => {
  const { sent, clock } = pinged();
  clock.tick();
  clock.tick();
  assert.deepEqual(sent, [PING]);
});
