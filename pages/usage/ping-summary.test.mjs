import assert from "node:assert/strict";
import test from "node:test";
import { PingSamples, trackPings } from "./ping-summary.mjs";
import { runSamples } from "./track.mjs";

test("a minute's round trips are told as median, 95th percentile, largest and count", () => {
  const samples = new PingSamples();
  for (const ms of [40, 10, 30, 20, 100]) samples.add(ms);
  assert.deepEqual(samples.take(), { median_ms: 30, p95_ms: 100, max_ms: 100, samples: 5 });
  assert.equal(samples.take(), null, "taken: none left");
});

test("a round trip not measured is no sample", () => {
  const samples = new PingSamples();
  for (const ms of [null, 0, -1, Number.NaN]) samples.add(ms);
  assert.equal(samples.take(), null);
});

test("each reporter minute with samples sends one ping event", () => {
  const sent = [];
  const samples = new PingSamples();
  const stop = trackPings("lobby", "relay", samples, (name, fields) =>
    sent.push({ name, ...fields }),
  );
  runSamples(); // nothing yet
  samples.add(52.4);
  runSamples();
  stop();
  assert.deepEqual(sent, [
    {
      name: "ping",
      link: "lobby",
      via: "relay",
      median_ms: 52,
      p95_ms: 52,
      max_ms: 52,
      samples: 1,
    },
  ]);
});
