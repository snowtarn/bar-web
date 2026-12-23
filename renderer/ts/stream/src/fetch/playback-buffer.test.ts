import assert from "node:assert/strict";
import { test } from "node:test";
import { bufferManifest, main, WORLD, WORLD_BYTES } from "../testing/buffer-manifest.ts";
import { FakeClock, FakeNetwork, settle } from "../testing/fake-network.ts";
import { type BufferOptions, PlaybackBuffer } from "./playback-buffer.ts";

const MB = 1_000_000;

// A buffer over `sizes` (bytes of the file per 8 s chunk, `unpacked` once unpacked) on a fake clock
// and network.
function setup(sizes: number[], options: Partial<BufferOptions> = {}, unpacked?: number) {
  const clock = new FakeClock();
  const net = new FakeNetwork(clock);
  const buffer = new PlaybackBuffer(
    bufferManifest(sizes, unpacked),
    net,
    clock,
    (name) => name,
    options,
  );
  const chunks = () => net.open.filter((name) => name !== WORLD); // those under way
  return { clock, net, buffer, chunks, status: () => buffer.status.value };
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

test("the next seconds come first, the world file before its chunks", () => {
  const s = setup([1000, 1000, 1000], { maxInFlight: 3 });
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, [WORLD, main(0), main(1)]);
  assert.ok(s.net.pending().every((r) => r.options.priority === "high"));
});

test("fetching ahead stops at the budget, in unpacked bytes", () => {
  const budget = { ...wide, targetSeconds: 1, budgetBytes: 350_000 };
  const s = setup([1000, 1000, 1000, 1000], budget, 100_000);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.chunks(), [main(0), main(1), main(2)]);
});

// 100 kB a chunk unpacked, and room for three chunks and the world file.
const threeFit = { budgetBytes: 350_000, maxInFlight: 10 };

test("the budget holds at 16 times the speed, where the urgent seconds need more", async () => {
  const s = setup(Array(40).fill(1000), threeFit, 100_000);
  s.buffer.setPlayback(16, false);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.chunks(), [main(0), main(1), main(2)]);
  await answerAll(s);
  s.buffer.setPlayHead(239);
  assert.deepEqual(s.chunks(), [main(3)]);
});

test("held playback goes on when all that fits is held, short of the mark", async () => {
  const s = setup(Array(40).fill(1000), { ...threeFit, resumeSeconds: 10 }, 100_000);
  s.buffer.setPlayback(16, false);
  s.buffer.startReadingAhead();
  assert.equal(s.status().holding, true);
  await answerAll(s);
  assert.deepEqual([s.status().holding, s.status().aheadSeconds], [false, 24]);
});

test("a short seek back makes room for the nearer chunks", async () => {
  const s = setup(Array(40).fill(1000), threeFit, 100_000);
  s.buffer.seek(2 * 240);
  s.buffer.startReadingAhead();
  await answerAll(s);
  assert.deepEqual(s.status().ranges, [[2 * 240, 5 * 240 - 1]]);
  s.buffer.seek(0);
  await answerAll(s);
  assert.deepEqual(s.status().ranges, [[0, 3 * 240 - 1]]);
});

test("one large file at a time; small ones beside it", () => {
  const s = setup([MB, MB, 1000], wide);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.chunks(), [main(0), main(2)]);
});

test("while the decoder waits for a file no large file is started beside it", () => {
  const s = setup([1000, MB, MB], wide);
  s.buffer.ready(main(0));
  s.buffer.startReadingAhead();
  assert.deepEqual(s.chunks(), [main(0)]);
});

test("fetching ahead stops at the look-ahead limit in seconds", () => {
  const s = setup([1000, 1000, 1000, 1000], { ...wide, targetSeconds: 1, aheadSeconds: 10 });
  s.buffer.startReadingAhead();
  assert.deepEqual(s.chunks(), [main(0), main(1)]);
});

test("while paused it fetches further ahead", () => {
  const s = setup([1000, 1000, 1000, 1000], { ...wide, targetSeconds: 1, aheadSeconds: 10 });
  s.buffer.setPlayback(1, true);
  s.buffer.startReadingAhead();
  assert.equal(s.chunks().length, 4);
});

test("a hidden page asks for nothing new", () => {
  const s = setup([1000, 1000]);
  s.buffer.setVisible(false);
  s.buffer.startReadingAhead();
  assert.deepEqual(s.net.open, []);
});

test("at most two low-priority requests are under way at once", async () => {
  const few = { targetSeconds: 1, aheadSeconds: 10, maxInFlight: 10 };
  const s = await started(Array(10).fill(1000), few);
  s.buffer.setPlayback(1, true); // further ahead
  assert.equal(s.net.pending().filter((r) => r.options.priority === "low").length, 2);
});

test("the status says how much is held ahead, and the ranges held", async () => {
  const s = await started([1000, 1000, 1000, 1000], { aheadSeconds: 16 });
  s.buffer.setPlayHead(119);
  await answerAll(s);
  assert.equal(s.status().aheadSeconds, 20); // frames 120 to 719
  assert.deepEqual(s.status().ranges, [[0, 719]]);
  assert.equal(s.status().bytesHeld, 3000 + WORLD_BYTES);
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

test("a seek cancels what is no longer needed", async () => {
  const s = setup(Array(40).fill(1000), { targetSeconds: 8, maxInFlight: 3 });
  s.buffer.startReadingAhead();
  s.net.finish(main(0), 1000);
  await settle();
  const before = s.net.pending().filter((r) => r.name !== WORLD);
  s.buffer.seek(30 * 240);
  assert.ok(before.every((r) => r.options.signal.aborted));
  assert.deepEqual(s.chunks(), [main(30)]);
});

test("a held file's bytes are handed over once, and let go once the play head passes them", async () => {
  const s = setup([1000, 1000, 1000]);
  s.buffer.ready(main(0));
  s.buffer.ready(main(1));
  s.net.finish(main(0), 1000, 0, Uint8Array.of(1));
  s.net.finish(main(1), 1000, 0, Uint8Array.of(2));
  await settle();
  assert.deepEqual(await s.buffer.take(main(0)), Uint8Array.of(1));
  assert.equal(await s.buffer.take(main(0)), null, "taken already: read from the cache");
  s.buffer.setPlayHead(240 * 2 - 1);
  assert.equal(s.status().bytesInMemory, 0, "passed: let go");
});

test("files that were passed or left behind by a seek are fetched as if never here", async () => {
  const s = setup(Array(40).fill(1000), { ...wide, aheadSeconds: 10, targetSeconds: 10 });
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
