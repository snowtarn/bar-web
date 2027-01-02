// A small game written as a recording and read back by the player's decoder.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BuilderListHeader,
  CommandRecord,
  DetailsAnswer,
  Flags,
} from "../../../../../renderer/ts/scene/dist/interface.js";
import { StreamDecoder } from "../../../../../renderer/ts/stream/src/decode/decoder.ts";
import { unpackFrame } from "../../../../../renderer/ts/stream/src/decode/frame-packet.ts";
import type { MemorySource } from "../../../../../renderer/ts/stream/src/fetch/source.ts";
import type { StreamFrame } from "../../../../../renderer/ts/stream/src/format/frame.ts";
import {
  DETAIL_WORDS,
  ORDER_WORDS,
} from "../../../../../renderer/ts/stream/src/format7/details.ts";
import { BUILDERS, regionOf } from "../../../../../renderer/ts/stream/src/format7/lists.ts";
import { openLocal } from "../../../../../renderer/ts/stream/src/testing/local-player.ts";
import type { DetailsFrame } from "../../../../../renderer/ts/stream/src/tracks/details-track.ts";
import type { ViewFrame } from "../../../../../renderer/ts/stream/src/tracks/view-track.ts";
import {
  event,
  FIRST,
  featureEvent,
  game,
  noShot,
  noTree,
  recording7,
  shot,
  tank,
  tree,
  turret,
  unitType,
} from "../../testing/format7-game.ts";

const EXPLOSION = 1;
const NOTHING = new Array(BUILDERS.words - 1).fill(0);
const COUNT = BuilderListHeader.count / 4;
const SOUND = 5;

/** What there is in a frame: the places of units, shots and trees, and the turrets' turns. */
class Scene {
  units = new Map<number, number>();
  readonly turns = new Map<number, number[]>();
  readonly shots = new Map<number, number>();
  readonly trees = new Map<number, number>();

  apply(p: StreamFrame): this {
    this.units = new Map(rowsOf(p.units, 8).map((u) => [u[0] as number, float(u, 2)]));
    for (const { id, records } of p.pieces)
      this.turns.set(
        id,
        rowsOf(records, 4).map((r) => (r[2] as number) & 0xffff),
      );
    for (const { slot, words } of p.projectiles) setOrDrop(this.shots, slot, words, 15, 4);
    for (const { slot, words } of p.features) setOrDrop(this.trees, slot, words, 2, 3);
    return this;
  }
}

function setOrDrop(
  to: Map<number, number>,
  slot: number,
  w: Uint32Array,
  flags: number,
  x: number,
) {
  if (w[flags] === 0) to.delete(slot);
  else to.set(slot, float(w, x));
}

const frameIn = (packet: ArrayBuffer) => unpackFrame(packet).frame;
const float = (words: Uint32Array, at: number) =>
  new Float32Array(words.slice(at, at + 1).buffer)[0] as number;
const rowsOf = (words: Uint32Array, per: number) =>
  Array.from({ length: words.length / per }, (_, i) => words.slice(i * per, (i + 1) * per));

async function open(source: MemorySource) {
  const decoder = await StreamDecoder.open(source);
  decoder.opened();
  return decoder;
}

/** The scene after each frame, played from the start. */
async function played(source: MemorySource): Promise<Scene[]> {
  const decoder = await open(source);
  const scene = new Scene();
  const out: Scene[] = [];
  for (let f = await decoder.next(); f; f = await decoder.next())
    out.push(structuredClone(scene.apply(frameIn(f.packet))));
  return out;
}

async function sought(source: MemorySource, t: number): Promise<Scene> {
  const { packet } = await (await open(source)).seek(FIRST + t);
  return structuredClone(new Scene().apply(frameIn(packet)));
}

const near = (actual: number | undefined, wanted: number, within: number) =>
  assert.ok(Math.abs((actual ?? Number.NaN) - wanted) <= within, `${actual} is not ${wanted}`);

/** A tank drives, waits and drives on; its turret turns; it fires; a tree falls and another grows. */
const battle = () =>
  game(24, (t) => ({
    units: [
      tank(3, { x: t < 10 ? t : t < 15 ? 10 : t - 5 }),
      ...(t >= 7 ? [tank(5, { x: 99 })] : []),
    ],
    pieces: [turret(3, t * 100), ...(t === 7 ? [turret(5, 1, 2)] : [])],
    projectiles: t === 6 ? [shot(4, FIRST + 6, 50)] : t === 13 ? [noShot(4)] : [],
    features: t === 9 ? [noTree(1)] : t === 14 ? [tree(8, 40)] : [],
  }));
const cut = { chunkFrames: 5, worldChunks: 2, trees: [tree(1, 20), tree(2, 30)] };

test("a game plays as it was, but for what nobody sees", async () => {
  const scenes = await played(recording7(battle(), cut));
  assert.equal(scenes.length, 24);
  scenes.forEach((s, t) => {
    near(s.units.get(3), t < 10 ? t : t < 15 ? 10 : t - 5, 1 / 32);
    near(s.turns.get(3)?.[0], t * 100, 16);
    assert.equal(s.units.has(5), t >= 7);
    assert.equal(s.shots.has(4), t >= 6 && t < 13);
    assert.equal(s.trees.has(1), t < 9);
    assert.equal(s.trees.has(8), t >= 14);
    assert.ok(s.trees.has(2));
  });
});

test("a seek to any frame gives what playing gives there", async () => {
  const source = recording7(battle(), cut);
  const scenes = await played(source);
  for (const [t, scene] of scenes.entries())
    assert.deepEqual(await sought(source, t), scene, `frame ${t}`);
});

test("what stands still over the seams between chunks does not move", async () => {
  const still = game(20, () => ({
    units: [tank(3, { x: 7.03, turned: 0.123 })],
    pieces: [],
  }));
  const decoder = await open(recording7(still, cut));
  const seen = new Set<string>();
  for (let f = await decoder.next(); f; f = await decoder.next())
    seen.add(frameIn(f.packet).units.slice(2, 7).join());
  assert.equal(seen.size, 1);
});

test("a seek gives the units near the water in the frames before it, as playing gave them", async () => {
  const tanks = game(12, (t) => ({ units: [tank(3, { x: t, y: 5 }), tank(1, { x: t, y: 100 })] }));
  const source = recording7(tanks, { chunkFrames: 12 });
  const scenes = await played(source);
  const player = await openLocal(source);
  await player.seek(FIRST + 11, 0);
  const before = player.takeUnitsBefore().map(({ frame, words }) => ({
    t: frame - FIRST,
    places: new Map(rowsOf(words, 8).map((u) => [u[0] as number, float(u, 2)])),
  }));
  const wanted = [0, 5].map((t) => ({ t, places: new Map([[3, scenes[t]?.units.get(3)]]) }));
  assert.deepEqual(before, wanted);
  assert.deepEqual(player.takeUnitsBefore(), []);
});

/** The frames, counted from 0, of the explosions a seek to frame `t` gives. */
async function explosionsAt(source: MemorySource, t: number): Promise<number[]> {
  const { packet } = await (await open(source)).seek(FIRST + t);
  return rowsOf(frameIn(packet).events, 12)
    .filter((e) => ((e[1] as number) & 0xff) === EXPLOSION)
    .map((e) => (e[0] as number) - FIRST);
}

const FEATURE = 4;
const [MADE, GONE] = [1, 2];

/** A tree falls in frame 9, the last but one of a chunk: gone and made anew in its place. */
const felling = () =>
  game(100, (t) => ({
    features: t === 9 ? [noTree(1, FIRST + 9), tree(8, 20, FIRST + 9)] : [],
    events:
      t === 9 ? [featureEvent(FIRST + 9, 1, GONE, 20), featureEvent(FIRST + 9, 8, MADE, 20)] : [],
  }));

/** What a frame says of the features: its events' frames counted from 0, ids, flags and places. */
const featureEventsOf = (packet: ArrayBuffer) =>
  rowsOf(frameIn(packet).events, 12)
    .filter((e) => ((e[1] as number) & 0xff) === FEATURE)
    .map((e) => [(e[0] as number) - FIRST, e[9], (e[10] as number) >>> 8, float(e, 2)]);

test("a seek gives the features made and gone in the seconds before, whichever chunk they were in", async () => {
  const fallen = [
    [9, 1, GONE, 20],
    [9, 8, MADE, 20],
  ];
  const source = recording7(felling(), { ...cut, trees: [tree(1, 20)] });
  for (const [t, wanted] of [
    [8, []],
    [9, fallen],
    [12, fallen],
    [68, fallen],
    [69, []],
  ] as const) {
    const { packet } = await (await open(source)).seek(FIRST + t);
    assert.deepEqual(featureEventsOf(packet), wanted, `frame ${t}`);
  }
});

test("a feature says the frame it was written in, in whichever chunk of its world file", async () => {
  const source = recording7(felling(), { ...cut, trees: [tree(1, 20)] });
  for (const t of [9, 11, 17]) {
    const { packet } = await (await open(source)).seek(FIRST + t);
    const written = frameIn(packet).features.find((f) => f.slot === 8)?.words[1];
    assert.equal(written, FIRST + 9, `frame ${t}`);
  }
});

/** Explosions of a damage radius by their frame. */
const explosions = (count: number, radii: Record<number, number>) =>
  game(count, (t) => ({
    events: radii[t] === undefined ? [] : [event(FIRST + t, EXPLOSION, 5, radii[t])],
  }));

test("a seek gives the explosions of the seconds before, whichever chunk they were in", async () => {
  assert.deepEqual(await explosionsAt(recording7(explosions(20, { 3: 24 }), cut), 11), [3]);
});

test("a seek gives older explosions of the chunk only if they are large", async () => {
  const source = recording7(explosions(120, { 1: 640, 2: 24, 90: 24 }), {
    chunkFrames: 120,
    worldChunks: 1,
  });
  assert.deepEqual(await explosionsAt(source, 100), [1, 90]);
});

test("a large explosion is kept over the chunks while its light burns", async () => {
  const source = recording7(explosions(560, { 1: 640, 2: 24 }), {
    chunkFrames: 240,
  });
  assert.deepEqual(await explosionsAt(source, 490), [1]);
  assert.deepEqual(await explosionsAt(source, 250), [1]);
});

test("a large explosion whose light is out is let go", async () => {
  const source = recording7(explosions(1000, { 1: 640 }), { chunkFrames: 240 });
  assert.deepEqual(await explosionsAt(source, 730), []);
});

test("sounds are given only when they are wanted", async () => {
  const frames = game(5, (t) => ({ events: t === 2 ? [event(FIRST + 2, SOUND, 5)] : [] }));
  const soundsIn = async (wanted: boolean) => {
    const decoder = await open(recording7(frames, cut));
    if (wanted) await decoder.addTrack("sound", FIRST);
    const counts: number[] = [];
    for (let f = await decoder.next(); f; f = await decoder.next())
      counts.push(frameIn(f.packet).events.length / 12);
    return counts;
  };
  assert.deepEqual(await soundsIn(true), [0, 0, 1, 0, 0]);
  assert.deepEqual(await soundsIn(false), [0, 0, 0, 0, 0]);
});

test("a track taken in use later reads no file again", async () => {
  const source = recording7(battle(), cut);
  const read: string[] = [];
  const file = source.file.bind(source);
  source.file = (name) => {
    read.push(name);
    return file(name);
  };
  const decoder = await open(source);
  await decoder.seek(FIRST + 7);
  const before = [...read];
  for (const track of ["view", "details", "sound"] as const)
    await decoder.addTrack(track, FIRST + 7);
  await decoder.next();
  assert.deepEqual(before, ["start.bin", "heights.bin", "worlds/0.bin", "chunks/1.bin"]);
  assert.deepEqual(read, before);
});

test("a file that is not whole is an error", async () => {
  for (const file of ["start.bin", "worlds/0.bin", "chunks/0.bin"]) {
    const source = recording7(battle(), cut);
    source.files.set(file, new Uint8Array(0));
    await assert.rejects(
      async () => (await open(source)).next(),
      new RegExp(`${file}: 0 bytes of`),
    );
  }
});

test("a track whose file failed is read when it is asked for again", async () => {
  const source = recording7(battle(), cut);
  const decoder = await open(source);
  const chunk = source.files.get("chunks/0.bin") as Uint8Array;
  source.files.delete("chunks/0.bin");
  await assert.rejects(decoder.addTrack("view", FIRST), /not found/);
  source.files.set("chunks/0.bin", chunk);
  assert.ok(await decoder.addTrack("view", FIRST));
});

test("builders that stopped in a chunk before are not at work in one without any", async () => {
  const atWork = (t: number, ...ids: number[]) => ({
    regions: [
      regionOf(BUILDERS, Uint32Array.from(ids.flatMap((id) => [id, ...NOTHING])), FIRST + t),
    ],
  });
  const frames = game(12, (t) => (t === 0 ? atWork(t, 7) : t === 3 ? atWork(t) : {}));
  const buildersIn = (packet: ArrayBuffer) =>
    frameIn(packet).regions.find((r) => r.region === BUILDERS.region)?.words[COUNT];
  const decoder = await open(recording7(frames, cut));
  assert.equal(buildersIn((await decoder.seek(FIRST + 1)).packet), 1);
  assert.equal(buildersIn((await decoder.seek(FIRST + 6)).packet), 0);
});

test("a side's view is caught up with from the chunk's start", async () => {
  const flags = (t: number) => ({
    allyTeam: 1,
    flags: Uint32Array.of(3, t),
    grid: null,
    radar: null,
  });
  const frames = game(12, (t) => ({
    view: { frame: FIRST + t, teams: t % 4 === 1 ? [flags(t)] : [] },
  }));
  const decoder = await open(recording7(frames, cut));
  await decoder.seek(FIRST + 7);
  const view = await decoder.addTrack<ViewFrame>("view", FIRST + 7);
  assert.equal(view?.start.frame, FIRST + 7);
  const side = view?.start.teams.find((team) => team.allyTeam === 1);
  assert.deepEqual(side?.flags, Uint32Array.of(3, 5));
});

const TANK = 12;

test("a unit type's names are known once it is met, played or sought", async () => {
  const names = [
    { def: TANK, bytes: Uint8Array.from({ length: 320 }, (_, i) => (i < 4 ? 65 : 0)) },
  ];
  const frames = game(12, (t) => ({ defNames: t === 7 ? names : [] }));
  const known = (f: DetailsFrame) => (f.names ?? []).map((n) => n.def);

  const playing = await open(recording7(frames, cut));
  const start = await playing.addTrack<DetailsFrame>("details", FIRST);
  assert.deepEqual(start?.start.names ?? [], []);
  const met = new Set<number>();
  for (let f = await playing.next(); f; f = await playing.next())
    if (f.details) for (const def of known(f.details)) met.add(def);
  assert.deepEqual([...met], [TANK]);

  const sought = await open(recording7(frames, cut));
  await sought.addTrack("details", FIRST);
  const { details } = await sought.seek(FIRST + 11);
  assert.deepEqual(details?.start.names, names);
});

test("a unit's details come and go in the frames they did", async () => {
  const details = (t: number) => ({
    frame: FIRST + t,
    units: t === 2 || t === 5 ? [{ id: t, bytes: new Uint8Array(112).fill(t) }] : [],
    gone: t === 7 ? [2] : [],
  });
  const decoder = await open(
    recording7(
      game(12, (t) => ({ details: details(t) })),
      cut,
    ),
  );
  const idsAt = async (t: number) => {
    await decoder.addTrack("details", FIRST);
    const { details } = await decoder.seek(FIRST + t);
    return details?.start.units.map((u) => u.id);
  };
  assert.deepEqual(await idsAt(1), []);
  assert.deepEqual(await idsAt(2), [2]);
  assert.deepEqual(await idsAt(4), [2]);
  assert.deepEqual(await idsAt(5), [2, 5]);
  assert.deepEqual(await idsAt(7), [5]);
});

/** A unit's details: its type and the kinds of its orders. */
function detailsWith(id: number, type: number, ...orders: number[]) {
  const words = new Uint32Array(DETAIL_WORDS + orders.length * ORDER_WORDS);
  const view = new DataView(words.buffer);
  view.setUint16(DetailsAnswer.unitDefId - DetailsAnswer.status, type, true);
  orders.forEach((kind, i) => {
    words[DETAIL_WORDS + i * ORDER_WORDS + CommandRecord.id / 4] = kind;
  });
  return { id, bytes: new Uint8Array(words.buffer) };
}

test("a unit with the id of one that died has its own orders, whatever its type", async () => {
  const units: Record<number, ReturnType<typeof detailsWith>[]> = {
    1: [detailsWith(7, 20, 1)],
    5: [detailsWith(7, 10, 2)],
  };
  const frames = game(8, (t) => ({
    details: { frame: FIRST + t, units: units[t] ?? [], gone: t === 3 ? [7] : [] },
  }));
  const decoder = await open(recording7(frames, { chunkFrames: 8 }));
  await decoder.addTrack("details", FIRST);
  const detailsAt = async (t: number) => (await decoder.seek(FIRST + t)).details?.start.units;
  assert.deepEqual(await detailsAt(2), [detailsWith(7, 20, 1)]);
  assert.deepEqual(await detailsAt(6), [detailsWith(7, 10, 2)]);
});

test("a unit with the id of one that died in the frame before is another unit", async () => {
  const OTHER = 9;
  const other = (words: Uint32Array) => words.with(1, OTHER);
  const frames = game(8, (t) => ({
    units: [
      t < 4
        ? tank(3, { x: t })
        : t === 4
          ? tank(3, { x: 4, flags: Flags.Destroyed })
          : other(tank(3, { x: 50 })),
    ],
    pieces: t === 0 ? [turret(3, 1)] : t === 4 ? [turret(3)] : t === 5 ? [turret(3, 5, 6)] : [],
  }));
  const decoder = await open(recording7(frames, { chunkFrames: 8 }));
  const { units, pieces } = frameIn((await decoder.seek(FIRST + 6)).packet);
  assert.equal((units[1] as number) & 0xffff, OTHER);
  assert.equal(pieces[0]?.records.length, 2 * 4);
});

test("a table changed during the game is given once while playing and whole after a seek", async () => {
  const change = (t: number, id: number) => ({
    frame: FIRST + t,
    table: 0,
    record: id,
    bytes: unitType(id, { height: 10 + t, name: "tank" }),
  });
  const changes = [change(3, 1), change(8, 2)];
  const source = recording7(
    game(12, () => ({})),
    { ...cut, tableChanges: changes },
  );
  const tablesIn = (packet: ArrayBuffer) => unpackFrame(packet).tables;

  const decoder = await open(source);
  const given: unknown[] = [];
  for (let f = await decoder.next(); f; f = await decoder.next()) given.push(...tablesIn(f.packet));
  assert.deepEqual(given, changes);
  assert.deepEqual(tablesIn((await decoder.seek(FIRST + 4)).packet), changes.slice(0, 1));
  assert.deepEqual(tablesIn((await decoder.seek(FIRST + 11)).packet), changes);
});

test("columns the player does not know are passed over", async () => {
  const source = recording7(battle(), cut);
  const known = await played(source);
  const { columns } = (await source.manifest()) as unknown as { columns: { name: string }[] };
  const team = columns.find((c) => c.name === "unit.team");
  if (team) team.name = "unit.mood";
  assert.deepEqual(await played(source), known);
});

test("shield, slow reload and EMP survive seeks across chunks and clear on ID reuse", async () => {
  const active = detailsWith(7, 20, 1);
  const bytes = new DataView(active.bytes.buffer);
  const at = (field: number) => field - DetailsAnswer.status;
  bytes.setFloat32(at(DetailsAnswer.maxHealth), 200, true);
  bytes.setFloat32(at(DetailsAnswer.paralyzeDamage), 300, true);
  bytes.setUint32(at(DetailsAnswer.shieldPercent), 35, true);
  bytes.setInt32(at(DetailsAnswer.reloadFrom), -20, true);
  bytes.setInt32(at(DetailsAnswer.reloadUntil), 300, true);
  const empty = detailsWith(7, 20, 1);
  const frames = game(12, (t) => ({
    details: {
      frame: FIRST + t,
      units: t === 2 ? [active] : t === 0 || t === 9 ? [empty] : [],
      gone: t === 8 ? [7] : [],
    },
  }));
  const decoder = await open(recording7(frames, { chunkFrames: 4 }));
  await decoder.addTrack("details", FIRST);
  const atFrame = async (t: number) => (await decoder.seek(FIRST + t)).details?.start.units;
  assert.deepEqual(await atFrame(6), [active]);
  assert.deepEqual(await atFrame(10), [empty]);
  assert.deepEqual(await atFrame(3), [active]);
  assert.deepEqual(await atFrame(1), [empty]);
});
