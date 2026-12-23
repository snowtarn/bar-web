import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FrameCopy,
  InterfaceReader,
  newPlaybackState,
} from "../../../scene/dist/reader/interface-reader.js";
import { EVENT_RECORD_WORDS, EventType, EventWord } from "../../../scene/dist/reader/layout.js";
import { EventCopy } from "../../../scene/dist/reader/shot-copies.js";
import { ViewCopy } from "../../../scene/dist/reader/view-copy.js";
import { HeaderField } from "../block/block-layout.ts";
import type { BufferStatus } from "../fetch/buffer-status.ts";
import type { MemorySource } from "../fetch/source.ts";
import { openLocal, portPair } from "../testing/local-player.ts";
import { FIRST, recording } from "../testing/recording.ts";
import type { TerrainPatch } from "../tracks/terrain-track.ts";
import { DecoderHost } from "../worker/decoder-host.ts";
import type { FromDecoder, ToDecoder } from "../worker/protocol.ts";
import type { StreamPlayer } from "./stream-player.ts";
import { StreamPlayer as Player } from "./stream-player.ts";

// The latest frame as the renderer reads it: its number and unit 1's x.
function drawn(player: StreamPlayer): [number, number] {
  const reader = new InterfaceReader(player.buffer, 0);
  const copy = new FrameCopy(reader.capacity);
  reader.readLatest(copy);
  return [copy.frame, copy.floats[2] as number];
}

const later = () => new Promise((resolve) => setTimeout(resolve, 2));

// Ticks, 0.1 s of the clock apart, until `until` holds.
async function tickUntil(player: StreamPlayer, until: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !until(); i++) {
    player.tick(i * 100);
    await later();
  }
  assert.ok(until(), "the player did not get there");
}

// Ticks at one time (nothing becomes due) until `until` holds.
async function waitUntil(player: StreamPlayer, until: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !until(); i++) {
    player.tick(0);
    await later();
  }
  assert.ok(until(), "the player did not get there");
}

test("the renderer's reader reads the frames the player publishes, across chunks", async () => {
  const player = await openLocal(recording(6, 4));
  await player.start(0);
  assert.deepEqual(drawn(player), [100, 1]);
  await tickUntil(player, () => player.frame === 105);
  assert.deepEqual(drawn(player), [105, 6]);
});

test("a seek shows the frame asked for", async () => {
  const player = await openLocal(recording(12, 4));
  await player.seek(109, 0);
  assert.deepEqual(drawn(player), [109, 10]);
  assert.equal(player.frame, 109);
});

test("frames are published at the playback speed, once they are decoded", async () => {
  const player = await openLocal(recording(12, 4));
  await player.start(0);
  await waitUntil(player, () => player.stats.queued >= 6);
  player.speed = 2;
  assert.equal(player.tick(100), 6); // 0.1 s at speed 2: 6 frames of 30 per second
  assert.equal(player.frame, 106);
});

test("a paused player publishes nothing", async () => {
  const player = await openLocal(recording(12, 4));
  await player.start(0);
  player.setPlayback(1, true, 0);
  await later();
  assert.equal(player.tick(1000), 0);
});

test("a view asked for is answered from the view track, as the engine side answers it", async () => {
  const player = await openLocal(recording(12, 4));
  await player.start(0);
  const reader = new InterfaceReader(player.buffer, 0);
  reader.writeViewRequest(1);
  const grid = reader.viewGrid();
  const view = new ViewCopy(reader.maxUnits, grid.width, grid.height, grid.cellSize);
  const shown = () => {
    reader.readView(view);
    return view.active;
  };
  await tickUntil(player, () => player.frame >= 103 && shown());
  assert.equal(view.allyTeam, 1);
  assert.equal(view.flags[3], 1);
});

test("a view stays shown after a seek", async () => {
  const player = await openLocal(recording(12, 4));
  await player.start(0);
  const reader = new InterfaceReader(player.buffer, 0);
  reader.writeViewRequest(1);
  const grid = reader.viewGrid();
  const view = new ViewCopy(reader.maxUnits, grid.width, grid.height, grid.cellSize);
  await tickUntil(player, () => {
    reader.readView(view);
    return view.active;
  });
  await player.seek(109, 0);
  reader.readView(view);
  assert.equal(view.allyTeam, 1);
  assert.equal(view.flags[3], 1);
});

test("a unit's details are answered from the details track, with its definition's names", async () => {
  const player = await openLocal(recording(30, 8));
  await player.seek(105, 0);
  const reader = new InterfaceReader(player.buffer, 0);
  reader.requestDetails(3);
  await tickUntil(player, () => reader.readDetails()?.unitId === 3);
  assert.equal(reader.readDetails()?.health, 50);
  assert.equal(reader.readDetails()?.humanName, "Pawn");
  await tickUntil(player, () => player.frame >= 110 && reader.readDetails()?.health === 40);
});

// An explosion's event record, of damage radius `radius`.
function explosion(frame: number, radius: number): Uint32Array {
  const words = new Uint32Array(EVENT_RECORD_WORDS);
  words[EventWord.frame] = frame;
  words[EventWord.typeKindWeapon] = EventType.Explosion;
  new Float32Array(words.buffer)[EventWord.radius] = radius;
  return words;
}

// The frames of the recording's events a reader finds in the player's block.
function eventFrames(player: StreamPlayer): number[] {
  const copy = new EventCopy(64);
  new InterfaceReader(player.buffer, 0).readEvents(copy);
  const frames = Array.from(
    { length: copy.count },
    (_, i) => copy.words[i * EVENT_RECORD_WORDS] as number,
  );
  return frames.filter((f) => f >= FIRST); // the fixture's block has earlier ones of its own
}

test("a seek gives the last frames' explosions, and older ones only if large", async () => {
  const events = new Map([
    [FIRST, explosion(FIRST, 640)],
    [FIRST + 1, explosion(FIRST + 1, 24)],
    [FIRST + 100, explosion(FIRST + 100, 24)],
  ]);
  const player = await openLocal(recording(150, 150, (n) => events.get(n) ?? new Uint32Array(0)));
  await player.seek(FIRST + 120, 0);
  assert.deepEqual(eventFrames(player), [FIRST, FIRST + 100]);
});

// A local player and the messages it posts to its decoder.
async function openSpied(source: MemorySource) {
  const [page, decoder] = portPair<FromDecoder, ToDecoder>();
  const posted: ToDecoder[] = [];
  const post = page.post.bind(page);
  page.post = (message, transfer) => {
    posted.push(message);
    post(message, transfer);
  };
  new DecoderHost(decoder, () => source);
  return { player: await Player.open(page, "local"), posted };
}

test("the decoder is asked for frames when the wanted frame moves on, not on every tick", async () => {
  const { player, posted } = await openSpied(recording(60, 20));
  await player.start(0);
  const wants = () => posted.filter((m) => m.type === "want").length;
  player.tick(0);
  const first = wants();
  assert.ok(first >= 1);
  for (let i = 0; i < 20; i++) player.tick(0); // nothing became due: nothing to ask again
  assert.equal(wants(), first);
  player.setPlayback(1, true, 0);
  for (let i = 0; i < 20; i++) player.tick(1000 + i);
  assert.equal(wants(), first, "paused");
  await waitUntil(player, () => player.stats.queued >= 20);
  player.setPlayback(1, false, 0);
  await tickUntil(player, () => player.frame >= 130);
  assert.ok(wants() > first, "asked again as the frames were played");
  assert.ok(wants() < 130 - 100, "but not for every frame");
});

// The playback status as the renderer's reader reads it.
function status(player: StreamPlayer) {
  const state = newPlaybackState();
  new InterfaceReader(player.buffer, 0).readPlayback(state);
  return state;
}

const publishCount = (player: StreamPlayer) =>
  new Uint32Array(player.buffer)[HeaderField.publishCount / 4] as number;

test("each seek begins an epoch, said in the status from the publish of its first frame", async () => {
  const player = await openLocal(recording(30, 8));
  await player.start(0);
  assert.deepEqual([status(player).epoch, status(player).epochPublish], [1, 1]);
  await tickUntil(player, () => player.frame >= 105);
  await player.seek(103, 0);
  assert.deepEqual([status(player).epoch, status(player).epochPublish], [2, publishCount(player)]);
  assert.equal(status(player).frame, 103);
  await player.seek(103, 0);
  assert.equal(status(player).epoch, 3, "the same frame again");
});

test("the playback status says the speed and pause", async () => {
  const player = await openLocal(recording(12, 4));
  await player.start(0);
  player.setPlayback(4, true, 0);
  player.tick(0);
  assert.deepEqual([status(player).speedFactor, status(player).paused], [0, true]);
  player.setPlayback(4, false, 0);
  player.tick(0);
  assert.deepEqual([status(player).speedFactor, status(player).wantedSpeed], [4, 4]);
});

// The status a debug log reads.
test("the status says what the player waits for: a seek, then frames the decoder has not sent", async () => {
  const player = await openLocal(recording(30, 8));
  const seeking = player.seek(105, 100);
  assert.equal(player.status(150).waitingFor, "seek");
  assert.equal(player.status(150).waitingMs, 50);
  await seeking;
  assert.equal(player.status(150).waitingFor, null);
  player.tick(150);
  player.tick(9000); // far past the frames received so far
  const waiting = player.status(9000);
  assert.equal(waiting.waitingFor, "frames");
  assert.equal(waiting.msSinceTick, 0);
  assert.equal(waiting.frame, 105);
  await tickUntil(player, () => player.frame >= 110);
  assert.equal(player.status(performance.now()).waitingFor, null);
});

test("the worker's logs reach the listener, those from before it was set first", async () => {
  const [page, decoder] = portPair<FromDecoder, ToDecoder>();
  new DecoderHost(decoder, () => recording(12, 4));
  const player = await Player.open(page, "local");
  const logs: string[] = [];
  decoder.post({ type: "log", level: "error", text: "early" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  player.onWorkerLog = (log) => logs.push(log.text);
  decoder.post({ type: "log", level: "warn", text: "late" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(logs, ["early", "late"]);
});

// A decoder that reports `rate` frames a second of its work, `seconds` times.
function reportRate(decoder: { post: (m: FromDecoder) => void }, rate: number, seconds: number) {
  const base = { requests: 0, bytesRead: 0, transferBytes: 0, transfers: 0, maxFrameMs: 0 };
  const rest = {
    outstandingBytes: 0,
    heapBytes: null,
    pumping: true,
    fetches: null,
    byKind: {},
    waits: [],
  };
  for (let s = 0; s <= seconds; s++) {
    const work = { framesDecoded: 1e6 + s * rate, decodeMs: 1e6 + s * 1000, waitMs: 0 };
    decoder.post({ type: "stats", stats: { ...base, ...work, ...rest } });
  }
}

test("a decoder slower than the speed asked: the player plays at its pace and says so", async () => {
  const [page, decoder] = portPair<FromDecoder, ToDecoder>();
  const post = decoder.post.bind(decoder);
  decoder.post = (m, transfer) => m.type !== "stats" && post(m, transfer); // only the reports below
  new DecoderHost(decoder, () => recording(12, 4));
  const player = await Player.open(page, "local");
  await player.start(0);
  reportRate({ post }, 19, 5); // the phone's late 8v8: about 19 frames a second
  await waitUntil(player, () => player.playingAt < 1);
  player.tick(0);
  assert.deepEqual([status(player).speedFactor, status(player).wantedSpeed], [0.5, 1]);
  assert.equal(player.status(0).playingAt, 0.5);
});

// A local player and its decoder's end of the conversation, to send it a buffer status.
async function openWithDecoderPort(source: MemorySource) {
  const [page, decoder] = portPair<FromDecoder, ToDecoder>();
  const posted: ToDecoder[] = [];
  const post = page.post.bind(page);
  page.post = (message, transfer) => {
    posted.push(message);
    post(message, transfer);
  };
  new DecoderHost(decoder, () => source);
  return { player: await Player.open(page, "local"), decoder, posted };
}

const bufferStatus = (holding: boolean): BufferStatus => ({
  state: holding ? "buffering" : "playing",
  holding,
  speed: 1,
  paused: false,
  visible: true,
  aheadSeconds: 0,
  ranges: [],
  throughputMbit: null,
  latencyMs: null,
  needMbit: 0,
  heaviest: null,
  sustainableSpeed: null,
  waitSeconds: null,
  inFlight: 0,
  bytesDownloaded: 0,
  bytesHeld: 0,
  bytesInMemory: 0,
  budgetBytes: 0,
  rebuffers: 0,
  retries: 0,
  lastError: null,
});

test("while the buffer holds playback no frame is published, and the clock waits", async () => {
  const { player, decoder } = await openWithDecoderPort(recording(12, 4));
  await player.start(0);
  await waitUntil(player, () => player.stats.queued >= 6);
  decoder.post({ type: "buffer", status: bufferStatus(true) });
  await waitUntil(player, () => player.connection.value?.holding === true);
  assert.equal(player.tick(10_000), 0);
  decoder.post({ type: "buffer", status: bufferStatus(false) });
  while (player.connection.value?.holding) {
    player.tick(10_000); // held until here
    await later();
  }
  assert.equal(player.tick(10_000 + 1000 / 30), 1, "one frame due since the hold ended");
});

test("speed, pause, visibility and the first picture are told to the decoder's side", async () => {
  const { player, posted } = await openWithDecoderPort(recording(12, 4));
  player.setPlayback(2, true, 0);
  player.setVisible(false);
  player.firstPictureDrawn();
  const told = posted.filter((m) => ["playback", "visible", "drawn"].includes(m.type));
  assert.deepEqual(told, [
    { type: "playback", speed: 2, paused: true },
    { type: "visible", visible: false },
    { type: "drawn" },
  ]);
});

// A crater at frame 105: the middle column of the fixture's 3 x 2 heightmap lowered to -5.
const crater = (n: number) =>
  n === 105
    ? [{ x1: 1, z1: 0, x2: 1, z2: 1, heights: new Uint32Array(Float32Array.of(-5, -5).buffer) }]
    : [];

// The heights as the renderer's reader copies them now.
function ground(player: StreamPlayer): number[] {
  return [...new InterfaceReader(player.buffer, 0).terrainCopy().heights];
}

test("the ground changes in the block in the frame it changed, and the terrain log says where", async () => {
  const player = await openLocal(recording(12, 4, undefined, undefined, crater));
  await player.start(0);
  const reader = new InterfaceReader(player.buffer, 0);
  const terrain = reader.terrainCopy();
  assert.deepEqual(ground(player), [-10, 4, 20, 30, 24, 50]);
  await tickUntil(player, () => player.frame >= 105);
  assert.equal(reader.readTerrain(terrain), true);
  assert.deepEqual([...terrain.heights], [-10, -5, 20, 30, -5, 50]);
  assert.deepEqual(terrain.since(0), [{ x1: 1, z1: 0, x2: 1, z2: 1 }]);
});

test("a seek gives the ground at its target, before and after a change, in another chunk", async () => {
  const player = await openLocal(recording(12, 4, undefined, undefined, crater));
  await player.seek(110, 0);
  assert.deepEqual(ground(player), [-10, -5, 20, 30, -5, 50]);
  await player.seek(102, 0);
  assert.deepEqual(ground(player), [-10, 4, 20, 30, 24, 50]);
});

// The middle column falls by 1 in every third frame, and rises back at 109.
const digging = (n: number): TerrainPatch[] => {
  const height = n === 109 ? 4 : FIRST - n;
  const heights = new Uint32Array(Float32Array.of(height, height).buffer);
  return n % 3 === 1 ? [{ x1: 1, z1: 0, x2: 1, z2: 1, heights }] : [];
};
const openDigging = () => openLocal(recording(12, 4, undefined, undefined, digging));

// The ground after each frame, played from the first one on.
async function groundPlayed(): Promise<Map<number, number[]>> {
  const player = await openDigging();
  await player.start(0);
  const grounds = new Map([[player.frame, ground(player)]]);
  for (let now = 0; player.frame < player.lastFrame; now += 10) {
    if (player.tick(now) > 0) grounds.set(player.frame, ground(player));
    await later();
  }
  return grounds;
}

test("a seek to any frame, and playing on from it, gives the ground of playing up to there", async () => {
  const played = await groundPlayed();
  const player = await openDigging();
  for (const target of [107, 111, 101, 103, 104, 110, 100]) {
    await player.seek(target, 0);
    assert.deepEqual(ground(player), played.get(target), `at ${target}`);
    await tickUntil(player, () => player.frame > target || target === player.lastFrame);
    assert.deepEqual(ground(player), played.get(player.frame), `after ${target}`);
  }
});
