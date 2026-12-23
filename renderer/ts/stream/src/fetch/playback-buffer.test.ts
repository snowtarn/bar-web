import assert from "node:assert/strict";
import { test } from "node:test";
import type { Manifest } from "../format/manifest.ts";
import { bufferManifest, details, main, sound, view } from "../testing/buffer-manifest.ts";
import { FakeClock, FakeNetwork, settle } from "../testing/fake-network.ts";
import { type BufferOptions, PlaybackBuffer } from "./playback-buffer.ts";

const MB = 1_000_000;

// A buffer over `sizes` (main file bytes per 8 s chunk) on a fake clock and network.
function setup(sizes: number[], options: Partial<BufferOptions> = {}) {
  return setupFor(bufferManifest(sizes), options);
}

// The same over main files that say they are of `unpacked` bytes once unpacked.
function setupUnpacked(sizes: number[], unpacked: number, options: Partial<BufferOptions>) {
  const m = bufferManifest(sizes);
  const chunks = m.chunks.map((c) => ({ ...c, unpacked }));
  return setupFor({ ...m, chunks }, { ...wide, ...options });
}

function setupFor(manifest: Manifest, options: Partial<BufferOptions>) {
  const clock = new FakeClock();
  const net = new FakeNetwork(clock);
  const buffer = new PlaybackBuffer(manifest, net, clock, (name) => name, options);
  return { clock, net, buffer, status: () => buffer.status.value };
}

// Answers every open request, each taking `ms` of the clock for its bytes.
async function answerAll(s: ReturnType<typeof setup>, ms = 100) {
  for (let round = 0; round < 100 && s.net.open.length > 0; round++) {
    const start = s.clock.now();
    s.clock.advance(ms);
    for (const name of s.net.open) s.net.finish(name, 10_000, start);
    await settle();
  }
}

// A buffer with chunk `n`'s files held and the first picture drawn.
async function started(sizes: number[], options: Partial<BufferOptions> = {}) {
  const s = setup(sizes, options);
  s.buffer.startReadingAhead();
  await answerAll(s);
  return s;
}

const wide = { maxInFlight: 100, maxInFlightLow: 100 };

test("before the first picture only what the decoder waits for is fetched", () => {
  const s = setup([1000, 1000, 1000]);
  s.buffer.ready(main(0));
  assert.deepEqual(s.net.open, [main(0)]);
});

test("ready resolves once the file is held", async () => {
  const s = setup([1000]);
  let held = false;
  s.buffer.ready(main(0)).then(() => {
    held = true;
  });
  s.net.finish(main(0), 1000);
  await settle();
  assert.ok(held);
});

test("the next seconds come first, the main file before its tracks", () => {
  const s = setup([1000, 1000, 1000], { maxInFlight: 3 });
  s.buffer.setTracks(["view", "details"]);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [main(0), view(0), details(0)]);
  assert.ok(s.net.pending().every((r) => r.options.priority === "high"));
});

test("the sound track is asked for after the view track and before the details track", () => {
  const s = setup([1000, 1000], { maxInFlight: 4 });
  s.buffer.setTracks(["details", "sound", "view"]);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [main(0), view(0), sound(0), details(0)]);
});

test("past the target, further main files and view tracks come before details", () => {
  const s = setup([1000, 1000, 1000], { ...wide, targetSeconds: 4 });
  s.buffer.setTracks(["view", "details"]);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [
    main(0),
    view(0),
    details(0),
    main(1),
    view(1),
    main(2),
    view(2),
    details(1),
    details(2),
  ]);
  assert.equal(s.net.pending()[3]?.options.priority, "low");
});

test("fetching ahead stops at the budget in bytes", () => {
  const kb100 = 100_000;
  const s = setup([1000, kb100, kb100, kb100], { ...wide, targetSeconds: 1, budgetBytes: 250_000 });
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [main(0), main(1), main(2)]);
});

test("one large file at a time; small ones beside it", () => {
  const s = setup([MB, MB, MB], { ...wide });
  s.buffer.setTracks(["view"]);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [main(0), view(0), view(1), view(2)]);
});

test("while the decoder waits for a file no large file is started beside it", () => {
  const s = setup([1000, MB, MB], { ...wide });
  s.buffer.ready(view(0));
  s.buffer.startReadingAhead();
  assert.ok(!s.net.open.includes(main(1)));
});

test("fetching ahead stops at the look-ahead limit in seconds", () => {
  const s = setup([1000, 1000, 1000, 1000], { ...wide, targetSeconds: 1, aheadSeconds: 10 });
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [main(0), main(1)]);
});

test("while paused it fetches further ahead", () => {
  const s = setup([1000, 1000, 1000, 1000], { ...wide, targetSeconds: 1, aheadSeconds: 10 });
  s.buffer.setPlayback(1, true);
  s.buffer.startReadingAhead();
  assert.equal(s.net.open.length, 4);
});

test("a hidden page asks for nothing new", () => {
  const s = setup([1000, 1000]);
  s.buffer.setVisible(false);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, []);
});

test("at most two low-priority requests are under way at once", () => {
  const s = setup([1000, 1000, 1000, 1000, 1000], { targetSeconds: 1, maxInFlight: 10 });
  s.buffer.startReadingAhead();
  assert.equal(s.net.pending().filter((r) => r.options.priority === "low").length, 1);
});

test("the status says how much is held ahead, and the ranges held", async () => {
  const s = await started([1000, 1000, 1000, 1000], { aheadSeconds: 16 });
  s.buffer.setPlayHead(119);
  await answerAll(s);
  assert.equal(s.status().aheadSeconds, 20); // frames 120 to 719
  assert.deepEqual(s.status().ranges, [[0, 719]]);
  assert.equal(s.status().bytesHeld, 3000);
});

test("playback is held when it runs low and goes on only once the resume mark is held", async () => {
  const s = await started(Array(10).fill(1000), { aheadSeconds: 16, resumeSeconds: 10 });
  assert.equal(s.status().holding, false);
  s.buffer.setPlayHead(460); // 0.6 s left of the chunks held
  assert.equal(s.status().state, "buffering");
  assert.equal(s.status().holding, true);
  s.net.finish(main(2), 1000);
  await settle();
  assert.equal(s.status().holding, true, "8.6 s held: under the resume mark");
  s.net.finish(main(3), 1000);
  await settle();
  assert.equal(s.status().holding, false);
  assert.equal(s.status().rebuffers, 1);
});

test("the throughput is measured from the answers", async () => {
  const s = setup([1000]);
  s.buffer.ready(main(0));
  s.clock.advance(1000);
  s.net.finish(main(0), 125_000, 0); // 1 Mbit in 1 s
  await settle();
  assert.equal(s.status().throughputMbit, 1);
  assert.equal(s.status().bytesDownloaded, 125_000);
});

test("a heavy stretch ahead is seen coming and fetched early at high priority", async () => {
  // a 1 Mbit/s link; chunks 4 to 7 need 2 Mbit/s each at speed 1
  const sizes = [125_000, 125_000, 125_000, 125_000, 2 * MB, 2 * MB, 2 * MB, 2 * MB];
  const s = setup(sizes, { ...wide, targetSeconds: 8 });
  s.buffer.ready(main(0));
  s.clock.advance(1000);
  s.net.finish(main(0), 125_000, 0);
  await settle();
  s.buffer.startReadingAhead();
  const priorities = s.net.pending().map((r) => r.options.priority);
  assert.ok(
    priorities.every((p) => p === "high"),
    `${priorities}`,
  );
  assert.deepEqual(s.status().heaviest, { frame: 960, mbit: 2 });
});

test("a link slower than the stream says so, with the speed it can keep up with", async () => {
  const s = setup(Array(10).fill(500_000)); // 0.5 Mbit/s at speed 1
  s.buffer.ready(main(0));
  s.clock.advance(1000);
  s.net.finish(main(0), 100_000, 0); // a 0.8 Mbit/s link
  await settle();
  s.buffer.setPlayback(2, false);
  assert.equal(s.status().throughputMbit, 0.8);
  assert.equal(s.status().needMbit, 1);
  assert.equal(s.status().sustainableSpeed, 1);
});

test("a seek cancels what is no longer needed and keeps what is held", async () => {
  const s = setup(Array(40).fill(1000), { targetSeconds: 8, maxInFlight: 3 });
  s.buffer.startReadingAhead();
  s.net.finish(main(0), 1000);
  await settle();
  const before = s.net.pending();
  s.buffer.seek(30 * 240);
  assert.ok(before.every((r) => r.options.signal.aborted));
  assert.deepEqual(s.net.open, [main(30), main(31), main(32)].slice(0, s.net.open.length));
  s.buffer.seek(0);
  assert.ok(!s.net.open.includes(main(0)), "chunk 0 is held: not fetched again");
});

test("a held file's bytes are handed over once, and let go once the play head passes them", async () => {
  const s = setup([1000, 1000, 1000]);
  s.buffer.ready(main(0));
  s.buffer.ready(main(1));
  s.net.finish(main(0), 1000, 0, Uint8Array.of(1));
  s.net.finish(main(1), 1000, 0, Uint8Array.of(2));
  await settle();
  assert.deepEqual((await s.buffer.take(main(0)))?.bytes, Uint8Array.of(1));
  assert.equal(await s.buffer.take(main(0)), null, "taken already: read from the cache");
  s.buffer.setPlayHead(240 * 2 - 1);
  assert.equal(await s.buffer.take(main(1)), null, "passed: let go");
});

test("files that say their unpacked size are kept as they are and count as that, up to twice the budget", () => {
  const s = setupUnpacked([1000, 1000, 1000, 1000], 100_000, {
    targetSeconds: 1,
    budgetBytes: 150_000,
  });
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [main(0), main(1), main(2)]);
  assert.ok(s.net.pending().every((r) => r.options.asItIs()));
});

test("unpacked files that were passed or left behind by a seek are fetched as if never here", async () => {
  const s = setupUnpacked(Array(40).fill(1000), 1000, { aheadSeconds: 10, targetSeconds: 10 });
  s.buffer.seek(30 * 240);
  s.buffer.startReadingAhead();
  await answerAll(s);
  s.buffer.seek(0);
  await answerAll(s);
  assert.deepEqual(s.status().ranges, [[0, 479]]);
  s.buffer.setPlayHead(239);
  assert.deepEqual(s.status().ranges[0]?.[0], 240);
});

test("the status says what the files kept take in memory", async () => {
  const s = setup([1000, 1000]);
  s.buffer.ready(main(0));
  s.net.finish(main(0), 1000, 0, new Uint8Array(300));
  await settle();
  assert.equal(s.status().bytesInMemory, 300);
  await s.buffer.take(main(0));
  s.buffer.setPlayback(1, true);
  assert.equal(s.status().bytesInMemory, 0);
});

test("the files read now or next are told apart from those that wait", () => {
  const s = setup(Array(5).fill(1000), wide);
  s.buffer.startReadingAhead();
  s.buffer.ready(main(4));
  const soon = s.net.pending().filter((r) => r.options.asItIs());
  assert.deepEqual(soon.map((r) => r.name).sort(), [main(0), main(1), main(4)]);
});

test("a seek does not cancel a file the decoder waits for", () => {
  const s = setup(Array(40).fill(1000));
  s.buffer.ready(main(3));
  s.buffer.seek(30 * 240);
  assert.ok(s.net.open.includes(main(3)));
});

test("a failed request is asked again after a pause that doubles", async () => {
  const s = setup([1000], { backoffMs: 500 });
  s.buffer.ready(main(0));
  s.net.fail(main(0));
  await settle();
  assert.equal(s.status().state, "retrying");
  assert.deepEqual(s.net.open, []);
  s.clock.advance(500);
  assert.deepEqual(s.net.open, [main(0)]);
  s.net.fail(main(0));
  await settle();
  s.clock.advance(500);
  assert.deepEqual(s.net.open, [], "the second pause is 1 s");
  s.clock.advance(500);
  assert.deepEqual(s.net.open, [main(0)]);
  assert.equal(s.status().retries, 2);
});

test("a request with no answer is given up after the timeout and asked again", async () => {
  const s = setup([1000], { firstByteTimeoutMs: 5000, backoffMs: 500 });
  s.buffer.ready(main(0));
  const first = s.net.pending()[0];
  s.clock.advance(5250);
  assert.ok(first?.options.signal.aborted);
  await settle();
  s.clock.advance(500);
  assert.deepEqual(s.net.open, [main(0)]);
  assert.match(s.status().lastError ?? "", /no answer/);
});

test("a transfer that stops is given up too", async () => {
  const s = setup([1000], { stallTimeoutMs: 3000 });
  s.buffer.ready(main(0));
  s.net.pending()[0]?.options.onProgress();
  s.clock.advance(3250);
  assert.ok(s.net.requests[0]?.options.signal.aborted);
  assert.match(s.status().lastError ?? "", /stalled/);
});

test("a file the server refuses three times fails for good, and the decoder is told", async () => {
  const s = setup([1000], { backoffMs: 10 });
  const outcome = s.buffer.ready(main(0)).then(
    () => "held",
    (e: Error) => e.message,
  );
  for (let i = 0; i < 3; i++) {
    s.net.refuse(main(0));
    await settle();
    s.clock.advance(100);
  }
  assert.match(await outcome, /HTTP 404/);
});

test("failing while the browser is offline is said as offline", async () => {
  const s = setup([1000]);
  s.buffer.ready(main(0));
  s.net.isOnline = false;
  s.net.fail(main(0));
  await settle();
  assert.equal(s.status().state, "offline");
});

test("listeners hear of each change of the status", async () => {
  const s = setup([1000]);
  const states: string[] = [];
  s.buffer.status.listen((v) => states.push(v.state));
  s.buffer.ready(main(0));
  s.net.fail(main(0));
  await settle();
  assert.ok(states.includes("retrying"));
});
