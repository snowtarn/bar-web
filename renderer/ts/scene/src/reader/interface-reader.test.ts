// The reader against the block the engine side's writer produced
// (tests/fixtures/render-interface/v13-block.bin, made by block-driver.cpp).
import assert from "node:assert/strict";
import { test } from "node:test";
import { TerrainCopy } from "../terrain/terrain-copy.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { fixtureReader } from "../testing/fixture-block.ts";
import { FeatureCopy } from "./feature-copies.ts";
import {
  BuilderCopy,
  FrameCopy,
  type InterfaceReader,
  locate,
  newCameraEcho,
  newPlaybackState,
  PieceCopy,
} from "./interface-reader.ts";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  FEATURE_RECORD_WORDS,
  FeatureEventFlags,
  FeatureWord,
  Flags,
  flags,
  GameEventKind,
  Header,
  highHalf,
  LIVE_VERSION,
  Locator,
  lowHalf,
  MAGIC,
  NO_WEAPON,
  OrdersAnswer,
  OrdersEntry,
  OrdersRequest,
  OrdersStatus,
  PlaybackStatus,
  PROJECTILE_RECORD_WORDS,
  ProjectileFlags,
  ProjectileWord,
  ShotKind,
  SoundChannel,
  SoundEventFlags,
  TeamStates,
  team,
  UNIT_RECORD_WORDS,
  UnitWord,
  unitDefId,
  ViewPart,
  ViewStatus,
} from "./layout.ts";
import { EventCopy, ProjectileCopy } from "./shot-copies.ts";
import { ViewCopy } from "./view-copy.ts";

// The four signed halves of an orientation's two words.
const halves = (xy: number, zw: number) => [lowHalf(xy), highHalf(xy), lowHalf(zw), highHalf(zw)];
// PackHeading(h) on the engine side: (0, sin h/2, 0, cos h/2) in 32767ths.
const packedHeading = (h: number) => [
  0,
  Math.round(Math.sin(h / 2) * 32767),
  0,
  Math.round(Math.cos(h / 2) * 32767),
];

function record(copy: FrameCopy, index: number) {
  const word = (w: number) => copy.words[index * UNIT_RECORD_WORDS + w] as number;
  const float = (w: number) => copy.floats[index * UNIT_RECORD_WORDS + w];
  return {
    id: word(UnitWord.id),
    def: unitDefId(word(UnitWord.defTeamFlags)),
    team: team(word(UnitWord.defTeamFlags)),
    flags: flags(word(UnitWord.defTeamFlags)),
    position: [float(UnitWord.x), float(UnitWord.y), float(UnitWord.z)],
    orientation: halves(word(UnitWord.orientationXY), word(UnitWord.orientationZW)),
    health: word(UnitWord.healthBuild) & 0xffff,
    built: word(UnitWord.healthBuild) >>> 16,
  };
}

test("reads the dimensions from the header", () => {
  const { reader } = fixtureReader();
  assert.equal(reader.running, true);
  assert.deepEqual(
    [
      reader.maxUnits,
      reader.capacity,
      reader.heightmapWidth,
      reader.heightmapHeight,
      reader.squareSize,
    ],
    [4, 8, 3, 2, 8],
  );
});

test("reads the heightmap in place, with the frame 8 crater", () => {
  const { reader } = fixtureReader();
  assert.deepEqual([...reader.heights()], [-10, 4, 20, 30, 24, 50]);
});

// A copy of the fixture's heightmap that has read `read` rectangles of its terrain log.
function terrainAt(read: number): TerrainCopy {
  const copy = new TerrainCopy(new Float32Array(6), 3, 2);
  copy.read = read;
  return copy;
}

test("a terrain copy holds the heights as now and reads only what is logged after it", () => {
  const { reader } = fixtureReader();
  const copy = reader.terrainCopy();
  assert.deepEqual([...copy.heights], [-10, 4, 20, 30, 24, 50]);
  assert.equal(copy.read, 1);
  assert.equal(reader.readTerrain(copy), false);
});

test("reading the terrain copies the rectangles logged since and notes each as a change", () => {
  const { reader } = fixtureReader();
  const copy = terrainAt(0);
  assert.equal(reader.readTerrain(copy), true);
  assert.deepEqual([...copy.heights], [0, 4, 0, 0, 24, 0]);
  assert.deepEqual(copy.since(0), [{ x1: 1, z1: 0, x2: 1, z2: 1 }]);
  assert.equal(copy.read, 1);
});

test("a reader further behind than the terrain log copies the whole heightmap", () => {
  const { reader } = fixtureReader();
  const copy = terrainAt(-4 >>> 0);
  assert.equal(reader.readTerrain(copy), true);
  assert.deepEqual([...copy.heights], [-10, 4, 20, 30, 24, 50]);
  assert.deepEqual(copy.since(0), [{ x1: 0, z1: 0, x2: 2, z2: 1 }]);
});

test("a terrain log being written is read later", () => {
  const { reader, buffer, offset } = fixtureReader();
  const words = new Uint32Array(buffer, offset);
  words[(words[Header.terrainOffset / 4] as number) / 4] = 1; // the sequence, odd
  const copy = terrainAt(0);
  assert.equal(reader.readTerrain(copy), false);
  assert.equal(copy.read, 0);
});

test("names the latest frame's simulation frame", () => {
  const { reader } = fixtureReader();
  assert.equal(reader.latestFrame(), 8);
});

test("copies the latest frame's unit records", () => {
  const { reader } = fixtureReader();
  const copy = new FrameCopy(reader.capacity);
  assert.equal(reader.readLatest(copy), true);
  assert.deepEqual([copy.frame, copy.unitCount], [8, 2]);
  assert.deepEqual(record(copy, 0), {
    id: 1,
    def: 12,
    team: 0,
    flags: Flags.BeingBuilt,
    position: [12, 11, 16],
    orientation: packedHeading(0.75),
    health: Math.round(0.25 * 65535),
    built: Math.round(0.5 * 65535),
  });
  assert.deepEqual(record(copy, 1), {
    id: 3,
    def: 40,
    team: 1,
    flags: Flags.Destroyed,
    position: [24, 5, 0],
    orientation: [0, 0, 8107, 31748], // tilted by 0.5 rad about z, on a slope
    health: 0,
    built: 65535,
  });
});

test("does not copy the same frame twice", () => {
  const { reader } = fixtureReader();
  const copy = new FrameCopy(reader.capacity);
  reader.readLatest(copy);
  assert.equal(reader.readLatest(copy), false);
});

test("skips a slot that is being written", () => {
  const { reader, buffer, offset } = fixtureReader();
  const header = new Uint32Array(buffer, offset, 32);
  const latestSlot = (header[Header.publishCount / 4] - 1) % 2;
  const slotWord =
    (offset + header[Header.frameSlotOffset / 4] + latestSlot * header[Header.frameSlotBytes / 4]) /
    4;
  new Uint32Array(buffer)[slotWord] += 1; // odd sequence
  assert.equal(reader.readLatest(new FrameCopy(reader.capacity)), false);
});

test("reads the engine side's camera echo", () => {
  const { reader } = fixtureReader();
  const echo = newCameraEcho();
  assert.equal(reader.readCameraEcho(echo), true);
  assert.deepEqual(
    [
      echo.sequence,
      echo.frame,
      echo.inputSequence,
      [...echo.position],
      [...echo.target],
      echo.fovY,
    ],
    [2, 8, 2, [100, 200, 300], [1, 2, 3], 0.75],
  );
});

test("writes a camera with an even sequence", () => {
  const { reader, buffer, offset } = fixtureReader();
  reader.writeCamera({
    position: Float32Array.of(1, 2, 3),
    target: Float32Array.of(4, 5, 6),
    fovY: 0.5,
  });
  const at = offset + new Uint32Array(buffer, offset)[Header.cameraInOffset / 4];
  assert.equal(new Uint32Array(buffer, at)[0], 2);
  assert.deepEqual([...new Float32Array(buffer, at + 8, 7)], [1, 2, 3, 4, 5, 6, 0.5]);
});

// A locator at byte 8 of a small buffer, of this live version unless `version` says otherwise.
function locatorBuffer(version = LIVE_VERSION): { buffer: ArrayBuffer; view: DataView } {
  const buffer = new ArrayBuffer(64);
  const view = new DataView(buffer, 8);
  view.setUint32(Locator.magic, MAGIC, true);
  view.setUint32(Locator.version, version, true);
  return { buffer, view };
}

test("finds the block and the live channels beside it through the locator once the block is published", () => {
  const { buffer, view } = locatorBuffer();
  view.setBigUint64(Locator.commandsAddress, 8192n, true);
  view.setBigUint64(Locator.answersAddress, 16384n, true);
  view.setBigUint64(Locator.uiAddress, 32768n, true);
  assert.equal(locate(buffer, 8), null);
  view.setBigUint64(Locator.blockAddress, 4096n, true);
  assert.deepEqual(locate(buffer, 8), { block: 4096, commands: 8192, answers: 16384, ui: 32768 });
});

test("refuses the locator of an engine of an earlier live version", () => {
  const { buffer } = locatorBuffer(LIVE_VERSION - 1);
  assert.throws(() => locate(buffer, 8), /live version is \d+; this page reads/);
});

test("refuses an address that holds no locator", () => {
  assert.throws(() => locate(new ArrayBuffer(64), 8), /no render interface locator at 8/);
});

test("reads the map's description", () => {
  const { reader } = fixtureReader();
  assert.deepEqual(reader.mapInfo(), {
    hasWater: true,
    voidWater: false,
    minHeight: -10,
    maxHeight: 50,
    waterSurfaceColour: [0.25, 0.5, 0.75],
    waterPlaneColour: [0, 0, 0.5],
    name: "Test Map 1.0",
    fileName: "maps/test.smf",
  });
});

test("reads the map's light for models", () => {
  const { reader } = fixtureReader();
  const f = Math.fround;
  assert.deepEqual(reader.lighting(), {
    sunDirection: [0, f(0.6), f(0.8)],
    specularExponent: 100,
    modelAmbient: [f(0.4), f(0.4), f(0.5)],
    modelDiffuse: [f(0.7), f(0.7), f(0.6)],
    modelSpecular: [0.5, 0.5, 0.5],
  });
});

test("reads the map's ground textures and light", () => {
  const { reader } = fixtureReader();
  const ground = reader.ground();
  const f = Math.fround;
  assert.ok(ground);
  assert.equal(ground.diffuseAlpha, true);
  assert.deepEqual(ground.splatScales, [f(0.016), f(0.016), f(0.004), f(0.006)]);
  assert.deepEqual(ground.diffuse, [1, 0.75, 0.5]);
  assert.deepEqual(ground.splatDetailNormalTex, [
    "maps/cliff_dnts.tga",
    "",
    "",
    "maps/sand_dnts.tga",
  ]);
  assert.deepEqual(
    [ground.splatDistrTex, ground.blendNormalsTex, ground.specularTex],
    ["maps/splat_distribution.dds", "maps/normals.dds", "maps/specular.dds"],
  );
});

test("reads the unit definition table by id", () => {
  const { reader } = fixtureReader();
  const defs = reader.readUnitDefs();
  assert.ok(defs);
  assert.deepEqual(
    defs.map((d) => [d.id, d.present, d.name]),
    [
      [0, false, ""],
      [1, true, "armpw"],
      [2, true, "armlab"],
    ],
  );
  const { footprintX, footprintZ, height, radius, model, textures, modelKnown } = defs[2];
  assert.deepEqual(
    { footprintX, footprintZ, height, radius, model, textures, modelKnown },
    {
      footprintX: 48,
      footprintZ: 96,
      height: 40,
      radius: 20,
      model: "armlab.s3o",
      textures: ["arm_color.dds", "arm_other.dds"],
      modelKnown: true,
    },
  );
  assert.equal(reader.unitDefsSequence, 2);
});

test("reads the team table with colours from 0 to 1", () => {
  const { reader } = fixtureReader();
  const teams = reader.readTeams();
  assert.ok(teams);
  assert.deepEqual(
    teams.map((t) => [t.id, t.allyTeam, t.colour, t.name, t.ai]),
    [
      [0, 0, [1, 0, 0], "red player", false],
      [1, 1, [0, 0, 1], "blue player", true],
    ],
  );
});

test("gives no table while it is being written", () => {
  const { reader, buffer, offset } = fixtureReader();
  const at = offset + new Uint32Array(buffer, offset)[Header.teamsOffset / 4];
  new Uint32Array(buffer, at)[0] += 1;
  assert.equal(reader.readTeams(), null);
});

test("reads the engine side's playback state", () => {
  const { reader } = fixtureReader();
  const state = {
    sequence: 0,
    frame: 0,
    speedFactor: 0,
    wantedSpeed: 0,
    paused: true,
    requestSequence: -1,
    epoch: -1,
    epochPublish: -1,
  };
  assert.equal(reader.readPlayback(state), true);
  assert.deepEqual(state, {
    sequence: 2,
    frame: 8,
    speedFactor: 2,
    wantedSpeed: 2,
    paused: false,
    requestSequence: 0,
    epoch: 1,
    epochPublish: 1,
  });
});

// The playback status's words, by field offset, as a source would write them.
function playbackStatus(buffer: ArrayBuffer, offset: number): Uint32Array {
  const at = offset + (new Uint32Array(buffer, offset)[Header.playbackStatusOffset / 4] as number);
  return new Uint32Array(buffer, at, 8);
}

test("reads the playback status's epoch and the publish its first frame had", () => {
  const { reader, buffer, offset } = fixtureReader();
  const status = playbackStatus(buffer, offset);
  status[PlaybackStatus.epoch / 4] = 3;
  status[PlaybackStatus.epochPublish / 4] = 41;
  const state = newPlaybackState();
  reader.readPlayback(state);
  assert.deepEqual([state.epoch, state.epochPublish], [3, 41]);
});

test("a playback status being written leaves the state as it was", () => {
  const { reader, buffer, offset } = fixtureReader();
  const state = newPlaybackState();
  playbackStatus(buffer, offset)[0] = 3;
  assert.equal(reader.readPlayback(state), false);
  assert.equal(state.frame, -1);
});

test("the same frame published again is read again", () => {
  const { reader, buffer, offset } = fixtureReader();
  const copy = new FrameCopy(reader.capacity);
  assert.equal(reader.readLatest(copy), true);
  assert.equal(reader.readLatest(copy), false);
  new Uint32Array(buffer, offset)[Header.publishCount / 4] += 2; // the same slot, published again
  assert.equal(reader.readLatest(copy), true);
});

test("writes a playback request with an even sequence", () => {
  const { reader, buffer, offset } = fixtureReader();
  reader.writePlayback({ speed: 4, paused: true });
  const at = offset + new Uint32Array(buffer, offset)[Header.playbackInOffset / 4];
  assert.deepEqual(
    [
      new Uint32Array(buffer, at)[0],
      new Float32Array(buffer, at)[1],
      new Uint32Array(buffer, at)[2],
    ],
    [2, 4, 1],
  );
});

test("writes an asset request's path, NUL-padded", () => {
  const { reader, buffer, offset } = fixtureReader();
  assert.equal(reader.requestAsset("maps/x.smf"), 2);
  const at = offset + new Uint32Array(buffer, offset)[Header.assetRequestOffset / 4];
  const path = new Uint8Array(buffer, at + 16, 12);
  assert.equal(new TextDecoder().decode(path), "maps/x.smf\0\0");
});

test("reads an asset answer and copies its bytes from outside the block", () => {
  const { reader, buffer, offset } = fixtureReader(8192);
  const answer = reader.readAssetAnswer();
  assert.deepEqual(answer, { requestSequence: 4, status: 1, byteLength: 12, dataOffset: -4096 });
  assert.ok(answer);
  new Uint8Array(buffer, offset - 4096, 12).set(new TextEncoder().encode("hello, asset"));
  assert.equal(new TextDecoder().decode(reader.assetBytes(answer)), "hello, asset");
});

test("releases an answer's bytes once it has copied them", () => {
  const { reader, buffer, offset } = fixtureReader(8192);
  const answer = reader.readAssetAnswer();
  assert.ok(answer);
  reader.assetBytes(answer);
  const header = new Uint32Array(buffer, offset, 32);
  const request = (offset + (header[Header.assetRequestOffset / 4] as number)) / 4;
  assert.equal(new Uint32Array(buffer)[request + 1], 4);
});

// ---- pieces ----

test("carries the counts of piece data written with each frame", () => {
  const { reader } = fixtureReader();
  const copy = new FrameCopy(reader.capacity);
  reader.readLatest(copy);
  assert.deepEqual([copy.piecesWritten, copy.pieceUnitsWritten], [1, 2]);
});

test("copies a unit's piece records with its entry", () => {
  const { reader } = fixtureReader();
  const pieces = new PieceCopy();
  assert.equal(reader.readPieces(1, pieces), true);
  assert.deepEqual([pieces.sequence, pieces.frame, pieces.count, pieces.unitDefId], [6, 8, 3, 12]);
  // piece 0: translation (1, 2, 3) in sixteenths, identity rotation
  assert.deepEqual([...pieces.words.subarray(0, 4)], [16 | (32 << 16), 48, 0, 0]);
});

test("a removed unit's entry has no pieces and a new sequence", () => {
  const { reader } = fixtureReader();
  const pieces = new PieceCopy();
  assert.equal(reader.readPieces(3, pieces), true);
  assert.deepEqual([pieces.sequence, pieces.count, pieces.unitDefId], [6, 0, 40]);
  assert.equal(reader.pieceSequence(2), 0); // never written
});

test("gives no pieces while the unit's entry is being written", () => {
  const { reader, buffer, offset } = fixtureReader();
  const header = new Uint32Array(buffer, offset, 32);
  const entry = (offset + (header[Header.pieceDirectoryOffset / 4] as number) + 16) / 4;
  new Uint32Array(buffer)[entry] = 7; // odd
  assert.equal(reader.readPieces(1, new PieceCopy()), false);
});

// ---- weapons, projectiles and events ----

function projectile(copy: ProjectileCopy, slot: number) {
  const at = slot * PROJECTILE_RECORD_WORDS;
  const word = (w: number) => copy.words[at + w] as number;
  const floats = (w: number) => [...copy.floats.subarray(at + w, at + w + 3)];
  return {
    frame: word(ProjectileWord.frame),
    id: word(ProjectileWord.id),
    kind: word(ProjectileWord.kindTeamWeapon) & 0xff,
    weapon: word(ProjectileWord.kindTeamWeapon) >>> 16,
    position: floats(ProjectileWord.position),
    velocity: floats(ProjectileWord.velocity),
    acceleration: floats(ProjectileWord.acceleration),
    flags: word(ProjectileWord.flags),
  };
}

function event(copy: EventCopy, index: number) {
  const at = index * EVENT_RECORD_WORDS;
  const packed = copy.words[at + EventWord.typeKindWeapon] as number;
  return {
    frame: copy.words[at + EventWord.frame],
    type: packed & 0xff,
    kind: (packed >>> 8) & 0xff,
    weapon: packed >>> 16,
    position: [...copy.floats.subarray(at + EventWord.position, at + EventWord.position + 3)],
    vector: [...copy.floats.subarray(at + EventWord.vector, at + EventWord.vector + 3)],
    radius: copy.floats[at + EventWord.radius],
    unit: copy.words[at + EventWord.unitId],
    duration: (copy.words[at + EventWord.teamFlagsDuration] as number) >>> 16,
  };
}

test("reads the weapon definition table by id", () => {
  const { reader } = fixtureReader();
  const defs = reader.readWeaponDefs();
  assert.equal(defs?.length, 3);
  assert.deepEqual(
    defs?.map((d) => [d.id, d.present, d.kind, d.name, d.areaOfEffect, d.size, d.thickness]),
    [
      [0, true, ShotKind.Cannon, "armham_cannon", 48, 2.5, 1.5],
      [1, true, ShotKind.Missile, "armrock_missile", 24, 2.5, 1.5],
      [2, true, ShotKind.Cannon, "armbanth_banthfootstep", 64, 2.5, 1.5],
    ],
  );
  assert.deepEqual(
    defs?.map((d) => d.harmless),
    [false, false, true],
  );
  assert.deepEqual(defs?.[0]?.colour, [1, 0xc0 / 255, 0x20 / 255]);
});

test("carries the event count and projectile slots written with each frame", () => {
  const { reader } = fixtureReader();
  const copy = new FrameCopy(reader.capacity);
  reader.readLatest(copy);
  assert.deepEqual([copy.eventsEnd, copy.projectilesWritten], [7, 2]);
});

test("copies the projectile slots in use: a keyframe and a corrected one", () => {
  const { reader } = fixtureReader();
  const copy = new ProjectileCopy(reader.projectileCapacity);
  assert.equal(reader.readProjectiles(copy), 2); // slot 2 was emptied: the table ends at 2
  assert.deepEqual([...copy.changed.subarray(0, 2)], [0, 1]);
  assert.deepEqual(projectile(copy, 0), {
    frame: 7,
    id: 21,
    kind: ShotKind.Cannon,
    weapon: 0,
    position: [8, 20, 8],
    velocity: [2, 1.5, 0],
    acceleration: [0, -0.10000000149011612, 0],
    flags: ProjectileFlags.Live,
  });
  assert.deepEqual(projectile(copy, 1).flags, ProjectileFlags.Live | ProjectileFlags.Corrected);
  assert.deepEqual(projectile(copy, 1).position, [17, 10, 3]);
});

test("copies only projectile slots whose sequence changed", () => {
  const { reader, buffer, offset } = fixtureReader();
  const copy = new ProjectileCopy(reader.projectileCapacity);
  reader.readProjectiles(copy);
  assert.equal(reader.readProjectiles(copy), 0);
  const header = new Uint32Array(buffer, offset, 64);
  const slot1 = (offset + (header[Header.projectilesOffset / 4] as number) + 32 + 64) / 4;
  new Uint32Array(buffer)[slot1] = 9; // odd: being written
  assert.equal(reader.readProjectiles(copy), 0);
  new Uint32Array(buffer)[slot1] = 10;
  assert.equal(reader.readProjectiles(copy), 1);
  assert.equal(copy.changed[0], 1);
});

test("after a restart every projectile slot in use is copied again", () => {
  const { reader } = fixtureReader();
  const copy = new ProjectileCopy(reader.projectileCapacity);
  reader.readProjectiles(copy);
  copy.restart();
  assert.equal(reader.readProjectiles(copy), 2);
  assert.deepEqual([...copy.changed.subarray(0, 2)], [0, 1]);
});

test("a projectile slot above the table's end counts as emptied", () => {
  const { reader, buffer, offset } = fixtureReader();
  const copy = new ProjectileCopy(reader.projectileCapacity);
  reader.readProjectiles(copy);
  const header = new Uint32Array(buffer, offset, 64);
  const table = (offset + (header[Header.projectilesOffset / 4] as number)) / 4;
  new Uint32Array(buffer)[table] = 1; // slotsInUse: only slot 0
  assert.equal(reader.readProjectiles(copy), 1);
  assert.equal(copy.changed[0], 1);
  assert.equal(projectile(copy, 1).flags, 0);
});

test("reads the events in order: a shot fired, a feature, an explosion, a beam, a sound, two features", () => {
  const { reader } = fixtureReader();
  const copy = new EventCopy(reader.eventCapacity);
  assert.equal(reader.readEvents(copy), 7);
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map((i) => event(copy, i).type),
    [
      EventType.WeaponFired,
      EventType.Feature,
      EventType.Explosion,
      EventType.Beam,
      EventType.Sound,
      EventType.Feature,
      EventType.Feature,
    ],
  );
  assert.deepEqual(event(copy, 0), {
    frame: 7,
    type: EventType.WeaponFired,
    kind: ShotKind.Cannon,
    weapon: 0,
    position: [8, 20, 8],
    vector: [2, 1.5, 0],
    radius: 0,
    unit: 3,
    duration: 0,
  });
  assert.deepEqual([event(copy, 2).radius, event(copy, 2).frame], [24, 8]);
  assert.deepEqual(
    [event(copy, 3).weapon, event(copy, 3).vector, event(copy, 3).duration],
    [NO_WEAPON, [16, 0, 8], 3],
  );
  assert.equal(reader.readEvents(copy), 0);
});

test("a reader that fell behind the ring counts what it lost", () => {
  const { reader, buffer, offset } = fixtureReader();
  const copy = new EventCopy(reader.eventCapacity);
  reader.readEvents(copy);
  const header = new Uint32Array(buffer, offset, 64);
  const ring = (offset + (header[Header.eventsOffset / 4] as number)) / 4;
  const words = new Uint32Array(buffer);
  words[ring] = 12; // written: five more
  words[ring + 1] = 16; // reserved: the writer is overwriting event 7 meanwhile
  assert.equal(reader.readEvents(copy), 4);
  assert.equal(copy.lost, 1);
  words[ring] = 31; // nineteen more, more than the ring's eight
  words[ring + 1] = 31;
  assert.equal(reader.readEvents(copy), 8);
  assert.equal(copy.lost, 1 + 11);
});

// ---- features, icon types and builders ----

function feature(copy: FeatureCopy, id: number) {
  const at = id * FEATURE_RECORD_WORDS;
  const word = (w: number) => copy.words[at + w] as number;
  return {
    frame: word(FeatureWord.frame) | 0,
    def: copy.def(id),
    team: copy.team(id),
    live: copy.live(id),
    position: [...copy.floats.subarray(at + FeatureWord.position, at + FeatureWord.position + 3)],
    orientation: halves(word(FeatureWord.orientationXY), word(FeatureWord.orientationZW)),
  };
}

function readAll(reader: InterfaceReader) {
  const events = new EventCopy(reader.eventCapacity);
  reader.readEvents(events);
  const copy = new FeatureCopy(reader.featureCapacity);
  return { events, copy, changed: reader.readFeatures(copy, events) };
}

test("reads the feature definition table: a wreck with a model, an engine tree", () => {
  const { reader } = fixtureReader();
  const defs = reader.readFeatureDefs();
  assert.equal(reader.featureDefCount, 3);
  assert.deepEqual(
    defs?.slice(1).map((d) => [d.id, d.present, d.modelKnown, d.tree, d.treeType, d.name, d.model]),
    [
      [1, true, true, false, 0, "armpw_dead", "armpw_dead.s3o"],
      [2, true, false, true, 3, "treetype3", ""],
    ],
  );
  assert.deepEqual(defs?.[1]?.textures, ["arm_wreck_color.dds", "arm_wreck_other.dds"]);
});

test("the first feature read looks at every slot", () => {
  const { reader } = fixtureReader();
  const { copy, changed } = readAll(reader);
  assert.equal(changed, 3); // slots 0 (emptied), 2 and 3; slot 1 was never written
  assert.deepEqual([...copy.changed.subarray(0, 3)], [0, 2, 3]);
  assert.equal(copy.scans, 1);
  assert.deepEqual(feature(copy, 2), {
    frame: 0,
    def: 2,
    team: 2,
    live: true,
    position: [16, 30, 0],
    orientation: [0, 0, 0, 32767],
  });
  assert.deepEqual([feature(copy, 0).live, feature(copy, 0).frame], [false, 8]);
  assert.deepEqual(feature(copy, 3).orientation, packedHeading(-1));
});

test("feature events say which slot changed, and how", () => {
  const { reader } = fixtureReader();
  const { events } = readAll(reader);
  const at = (i: number) => i * EVENT_RECORD_WORDS;
  const id = (i: number) => events.words[at(i) + EventWord.unitId];
  const how = (i: number) =>
    ((events.words[at(i) + EventWord.teamFlagsDuration] as number) >>> 8) & 0xff;
  assert.deepEqual(
    [1, 5, 6].map((i) => [id(i), how(i)]),
    [
      [0, FeatureEventFlags.Created],
      [0, FeatureEventFlags.Removed],
      [3, FeatureEventFlags.Created],
    ],
  );
});

test("after the first read only the slots that feature events name are looked at", () => {
  const { reader, buffer, offset } = fixtureReader();
  const { events, copy } = readAll(reader);
  const header = new Uint32Array(buffer, offset, 64);
  const table = (offset + (header[Header.featuresOffset / 4] as number)) / 4;
  const words = new Uint32Array(buffer);
  const slot2 = table + 8 + 2 * FEATURE_RECORD_WORDS;
  words[slot2] = (words[slot2] as number) + 2; // slot 2 rewritten, without an event
  assert.equal(reader.readFeatures(copy, events), 0); // the table's write count is unchanged
  words[table + 4] = (words[table + 4] as number) + 1; // writes
  events.count = 0; // no feature event
  assert.equal(reader.readFeatures(copy, events), 0);
  events.lost++; // the reader lost events: it looks at every slot
  assert.equal(reader.readFeatures(copy, events), 1);
  assert.equal(copy.changed[0], 2);
});

test("reads the icon type table: the engine's default first, the game's after", () => {
  const { reader } = fixtureReader();
  const types = reader.readIconTypes();
  assert.deepEqual(
    types?.map((t) => [t.name, t.bitmap, t.size, t.distance, t.radiusAdjust]),
    [
      ["default", "bitmaps/defaultradardot.png", 1, 1, false],
      ["armpw", "icons/bot_t1.png", 1.25, 1, true],
    ],
  );
  assert.deepEqual(types?.[1]?.texCoords, [0, 0, 1, 1]);
});

test("each unit definition names its icon type", () => {
  const { reader } = fixtureReader();
  assert.deepEqual(
    reader
      .readUnitDefs()
      ?.slice(1)
      .map((d) => [d.name, d.iconType]),
    [
      ["armpw", 1],
      ["armlab", 0],
    ],
  );
});

test("copies the frame's builders at work", () => {
  const { reader } = fixtureReader();
  const copy = new BuilderCopy(reader.builderCapacity);
  assert.equal(reader.readBuilders(copy), true);
  assert.deepEqual([copy.frame, copy.count], [8, 1]);
  const w = copy.words;
  assert.deepEqual(
    [
      w[0],
      (w[1] as number) & 0xff,
      ((w[1] as number) >> 8) & 0xff,
      ((w[1] as number) >> 16) & 0xff,
      (w[1] as number) >>> 24,
    ],
    [1, 2, 1, 2, 1],
  );
  assert.equal(w[2], (3 | (5 << 8) | (0xff << 16) | (0xff << 24)) >>> 0); // nano pieces 3 and 5
  assert.deepEqual([...copy.floats.subarray(4, 8)], [24, 2, 3, 12]);
  assert.equal(w[3], 3);
});

// ---- teams, players, the view, details and game events ----

test("wind speed is the length of the frame's wind vector", () => {
  const { reader, buffer, offset } = fixtureReader();
  const view = new DataView(buffer, offset);
  const wind = view.getUint32(Header.teamStatesOffset, true) + TeamStates.wind;
  view.setFloat32(wind, -3, true);
  view.setFloat32(wind + 4, 0, true);
  view.setFloat32(wind + 8, 4, true);
  assert.equal(reader.readTeamStates()?.windSpeed, 5);
});

test("team states: resources in Spring.GetTeamResources' order, unit count, dead", () => {
  const { reader } = fixtureReader();
  const states = reader.readTeamStates();
  assert.ok(states);
  assert.equal(states.frame, 8);
  assert.deepEqual(
    states.teams.map((t) => [t.team, t.present, t.dead, t.unitCount]),
    [
      [0, true, false, 12],
      [1, true, true, 12],
    ],
  );
  assert.deepEqual(states.teams[1]?.metal, {
    current: 200,
    storage: 201,
    pull: 202,
    income: 203,
    expense: 204,
    share: 205,
    excess: 206,
  });
  assert.equal(states.teams[0]?.energy.income, 1003);
});

test("players: names, teams, spectators, cpu and ping", () => {
  const { reader } = fixtureReader();
  const players = reader.readPlayers();
  assert.deepEqual(
    players?.map((p) => [p.id, p.team, p.name, p.spectator, p.active, p.fromDemo, p.country]),
    [
      [0, 0, "red player", false, true, true, "SE"],
      [1, 1, "watcher", true, false, false, "SE"],
    ],
  );
  assert.deepEqual(
    [players?.[0]?.cpuUsage, players?.[0]?.ping, players?.[0]?.rank],
    [0.25, 120, 3],
  );
});

test("the view: ally team, unit flags, grid and radar errors, each copied once", () => {
  const { reader } = fixtureReader();
  const grid = reader.viewGrid();
  assert.deepEqual(grid, { width: 2, height: 1, cellSize: 64 });
  const view = new ViewCopy(reader.maxUnits, grid.width, grid.height, grid.cellSize);
  assert.equal(reader.readView(view), true);
  assert.deepEqual(
    [view.allyTeam, view.sinceFrame, view.active, view.gridActive],
    [1, 8, true, true],
  );
  assert.deepEqual([view.flags[1], view.flags[3]], [6, 31]);
  assert.deepEqual(Array.from(view.grid), [7, 12]);
  assert.equal(view.cellAt(70, 10), 12);
  assert.deepEqual([view.cellAt(-200, 10), view.cellAt(200, 90)], [7, 12]); // off the map: the nearest cell
  const error = new Float32Array(3);
  assert.equal(view.radarError(1, error, 0), true);
  assert.deepEqual(Array.from(error), [6, 0.5, -3]);
  assert.equal(view.radarError(3, error, 0), false);
  assert.equal(reader.readView(view), false); // nothing new
});

// The view's grid in the block at `offset`, written as the engine writes it: under its sequence.
function gridPart(buffer: ArrayBufferLike, offset: number) {
  const word = (at: number) => new DataView(buffer).getUint32(at, true);
  const view = offset + word(offset + Header.viewOffset);
  const at = view + word(view + ViewStatus.gridOffset);
  const write = (cells: number[]) => {
    new Uint8Array(buffer).set(cells, at + ViewPart.bytes);
    new DataView(buffer).setUint32(at, word(at) + 2, true);
  };
  return { write };
}

test("a grid written again while it is copied is not shown half new: the last whole one stays", () => {
  const { reader, buffer, offset } = fixtureReader();
  const size = reader.viewGrid();
  const view = new ViewCopy(reader.maxUnits, size.width, size.height, size.cellSize);
  reader.readView(view);
  const grid = gridPart(buffer, offset);
  grid.write([1, 1]);
  // the engine starts on the next grid just after this one's cells were copied
  const { nextGrid } = view;
  const set = nextGrid.set.bind(nextGrid);
  nextGrid.set = (cells) => {
    set(cells);
    grid.write([2, 2]);
  };
  reader.readView(view);
  assert.deepEqual([...view.grid], [7, 12]);
  assert.equal(view.gridCopies, 1);
  nextGrid.set = set;
  reader.readView(view);
  assert.deepEqual([...view.grid], [2, 2]);
  assert.equal(view.gridCopies, 2);
});

test("reading a view that has not changed allocates nothing", () => {
  const { reader } = fixtureReader();
  const grid = reader.viewGrid();
  const view = new ViewCopy(reader.maxUnits, grid.width, grid.height, grid.cellSize);
  reader.readView(view);
  assert.ok(bytesPerCall(() => reader.readView(view)) < NO_ALLOCATION);
});

test("a view request is written under its sequence", () => {
  const { reader, buffer, offset } = fixtureReader();
  const sequence = reader.writeViewRequest(0);
  const header = new DataView(buffer, offset);
  const at = new DataView(buffer, offset + header.getUint32(160, true)); // viewRequestOffset
  assert.deepEqual([at.getUint32(0, true), at.getInt32(4, true)], [sequence, 0]);
  assert.equal(sequence % 2, 0);
});

test("the details answer: health, what it builds, names and its queue", () => {
  const { reader } = fixtureReader();
  const details = reader.readDetails();
  assert.ok(details);
  assert.deepEqual(
    [details.requestSequence, details.unitId, details.frame, details.found, details.unitDefId],
    [4, 1, 8, true, 2],
  );
  assert.deepEqual([details.factory, details.builder, details.beingBuilt], [true, true, false]);
  assert.deepEqual([details.health, details.maxHealth, details.experience], [1500, 2000, 0.5]);
  assert.deepEqual([details.metalUse, details.energyUse], [2.5, 30]);
  assert.deepEqual(
    [details.buildeeId, details.buildeeDefId, details.buildeeProgress],
    [1, 1, 0.25],
  );
  assert.deepEqual(
    [details.humanName, details.tooltip, details.buildPic],
    ["Bot Lab", "Produces Tech 1 Bots", "unitpics/ARMLAB.DDS"],
  );
  assert.deepEqual(
    details.commands.map((c) => [c.id, c.options, c.paramCount]),
    [
      [-1, 0, 0],
      [-1, 0, 0],
      [10, 32, 3],
    ],
  );
  assert.deepEqual(details.commands[2]?.params.slice(0, 3), [100, 20, 300]);
});

test("the details answer: a factory's rally orders after its queue", () => {
  const details = fixtureReader().reader.readDetails();
  assert.ok(details);
  assert.deepEqual(
    [details.rallyCount, details.rally.map((c) => c.params.slice(0, 3))],
    [1, [[400, 30, 500]]],
  );
});

test("the orders answer holds several units' queues in one pool", () => {
  const { reader } = fixtureReader();
  const words = new Uint32Array(OrdersAnswer.bytes / 4);
  assert.equal(reader.readOrdersInto(words), true);
  const bytes = new DataView(words.buffer);
  const entry = (i: number, field: number) => OrdersAnswer.entries + i * OrdersEntry.bytes + field;
  assert.deepEqual(
    [words[OrdersAnswer.count / 4], words[OrdersAnswer.recordsWritten / 4], reader.ordersSequence],
    [2, 5, 2],
  );
  assert.deepEqual(
    [
      bytes.getUint16(entry(0, OrdersEntry.commandsWritten), true),
      bytes.getUint8(entry(0, OrdersEntry.rallyWritten)),
    ],
    [3, 2],
  );
  assert.equal(bytes.getUint8(entry(1, OrdersEntry.status)), OrdersStatus.NoUnit);
});

test("an orders request names the units under its sequence", () => {
  const { reader, buffer, offset } = fixtureReader();
  const ids = [4, 9, 2];
  const sequence = reader.requestOrders({ idAt: (i) => ids[i] as number }, 3);
  const header = new DataView(buffer, offset);
  const at = new DataView(buffer, offset + header.getUint32(Header.ordersRequestOffset, true));
  assert.deepEqual(
    [0, 4, 8, 12, 16].map((k) => at.getUint32(k, true)),
    [sequence, 3, 0, 0, 0],
  );
  assert.deepEqual(
    [0, 1, 2].map((i) => at.getUint32(OrdersRequest.unitIds + 4 * i, true)),
    ids,
  );
});

test("a details request is written under its sequence", () => {
  const { reader, buffer, offset } = fixtureReader();
  const sequence = reader.requestDetails(3);
  const header = new DataView(buffer, offset);
  const at = new DataView(buffer, offset + header.getUint32(168, true)); // detailsRequestOffset
  assert.deepEqual([at.getUint32(0, true), at.getUint32(4, true)], [sequence, 3]);
});

test("unit definitions carry their tech level and commander flag", () => {
  const defs = fixtureReader().reader.readUnitDefs();
  assert.deepEqual(
    defs?.map((d) => [d.name, d.techLevel, d.commander]),
    [
      ["", 0, false],
      ["armpw", 1, false],
      ["armlab", 2, true],
    ],
  );
});

test("a weapon definition says whether it is nuclear", () => {
  const defs = fixtureReader().reader.readWeaponDefs();
  assert.deepEqual(
    defs?.map((d) => d.nuclear),
    [false, true, false],
  );
});

test("team statistics: the running totals by team, with the engine's history interval", () => {
  const statistics = fixtureReader().reader.readTeamStatistics();
  assert.ok(statistics);
  assert.deepEqual([statistics.frame, statistics.historyFrames], [8, 450]);
  assert.deepEqual(
    statistics.teams.map((t) => [
      t.team,
      t.present,
      t.metalUsed,
      t.energyProduced,
      t.damageDealt,
      t.damageReceived,
      t.unitsProduced,
      t.unitsKilled,
      t.unitsDied,
    ]),
    [
      [0, true, 10, 100, 250, 125, 4, 1, 0],
      [1, true, 20, 200, 500, 250, 8, 2, 0],
    ],
  );
});

test("the game event log: a first tier 2 unit, a team out and its ally team eliminated", () => {
  const { reader } = fixtureReader();
  const log = reader.readGameEvents(0);
  assert.ok(log);
  assert.deepEqual([log.count, log.lost], [3, 0]);
  assert.deepEqual(
    log.events.map((e) => [e.frame, e.kind, e.team, e.allyTeam, e.def, e.unitId]),
    [
      [8, GameEventKind.FirstTier2, 1, 1, 2, 3],
      [8, GameEventKind.TeamDied, 0, 0, 0, 0xffffffff],
      [8, GameEventKind.AllyTeamEliminated, 255, 0, 0, 0xffffffff],
    ],
  );
  assert.deepEqual(
    reader.readGameEvents(2)?.events.map((e) => e.kind),
    [GameEventKind.AllyTeamEliminated],
  );
  assert.deepEqual(reader.readGameEvents(9)?.events, []);
});

// ---- sounds ----

test("the sound item table: no sound first, then each sound with how it plays", () => {
  const { reader } = fixtureReader();
  const items = reader.readSoundItems();
  assert.ok(items);
  assert.deepEqual(
    items.map((s) => [s.present, s.name, s.file, s.in3d, s.maxConcurrent, s.priority, s.maxDist]),
    [
      [false, "", "", false, 0, 0, 0],
      [true, "flashemg", "sounds/weapons/flashemg.wav", true, 7, 0, 0],
      [true, "xplomed2", "sounds/weapons/xplomed2.wav", false, 16, 1, 3000],
    ],
  );
  assert.deepEqual(
    [items[1]?.gain, items[1]?.gainMod, items[1]?.pitchMod, items[1]?.rolloff].map((v) =>
      Math.fround(v ?? 0),
    ),
    [0.36, 0.06, 0.17, 1.4].map(Math.fround),
  );
});

test("a Sound event names its sound, channel, place, volume and source", () => {
  const { reader } = fixtureReader();
  const copy = new EventCopy(reader.eventCapacity);
  reader.readEvents(copy);
  const sound = event(copy, 4);
  assert.deepEqual(
    [sound.frame, sound.kind, sound.weapon, sound.position, sound.radius, sound.unit],
    [8, SoundChannel.Battle, 2, [4, 5, 4], 2.5, 1],
  );
  const flags =
    ((copy.words[4 * EVENT_RECORD_WORDS + EventWord.teamFlagsDuration] as number) >>> 8) & 0xff;
  assert.equal(flags, SoundEventFlags.Positioned);
});
