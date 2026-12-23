// Reads the render interface block in place, through typed-array views on the
// memory that holds it (the engine's shared wasm memory, or any buffer with a
// copy of the block). Frames are sequence-locked: a frame is copied out record
// by record into a FrameCopy and kept only if its slot did not change meanwhile.

import { MIN_SLOTS } from "../frame/growth.ts";
import {
  type TerrainCopy,
  TerrainCopy as TerrainCopyOf,
  type TerrainRect,
} from "../terrain/terrain-copy.ts";
import type { MapTerms } from "../terrain/water-look.ts";
import type { FeatureCopy } from "./feature-copies.ts";
import {
  AssetRequest,
  AssetResponse,
  BUILDER_RECORD_WORDS,
  BuilderList,
  Camera,
  Details as DetailsLayout,
  DetailsRequest as DetailsRequestLayout,
  EVENT_RECORD_WORDS,
  EventRing,
  EventType,
  EventWord,
  FEATURE_RECORD_WORDS,
  FeatureTable,
  FrameSlot,
  GameEvents,
  Ground,
  Header,
  LAYOUT_VERSION,
  LIVE_VERSION,
  Lighting,
  Locator,
  MAGIC,
  MAX_ORDER_UNITS,
  OrdersRequest,
  PIECE_RECORD_WORDS,
  PieceEntry,
  PlaybackRequest,
  PlaybackStatus,
  PROJECTILE_RECORD_WORDS,
  ProjectileFlags,
  ProjectileTable,
  ProjectileWord,
  RADAR_ERROR_RECORD_WORDS,
  State,
  Table,
  TeamStates as TeamStatesLayout,
  TeamStatistics as TeamStatisticsLayout,
  TerrainChange,
  TerrainLog,
  UNIT_RECORD_WORDS,
  UnitWord,
  ViewPart,
  ViewRequest as ViewRequestLayout,
  ViewStatus,
  Water,
} from "./layout.ts";
import { RecordCopy } from "./record-copy.ts";
import {
  type FeatureDefInfo,
  type GroundRecord,
  type IconTypeInfo,
  type LightingRecord,
  type MapInfoRecord,
  parseFeatureDefs,
  parseGround,
  parseIconTypes,
  parseLighting,
  parseMapInfo,
  parseTeams,
  parseUnitDefs,
  parseWeaponDefs,
  type TeamInfo,
  type UnitDefInfo,
  type WeaponDefInfo,
} from "./records.ts";
import type { EventCopy, ProjectileCopy } from "./shot-copies.ts";
import { parseSoundItems, type SoundItemInfo } from "./sound-records.ts";
import {
  type GameEventLog,
  parseGameEvents,
  parseTeamStatistics,
  type TeamStatistics,
} from "./statistics-records.ts";
import {
  type PlayerInfo,
  parseDetails,
  parsePlayers,
  parseTeamStates,
  type TeamStates,
  type UnitDetails,
} from "./team-records.ts";
import type { ViewCopy } from "./view-copy.ts";
import { parseWater } from "./water-record.ts";

export interface Playback {
  speed: number; // wanted speed factor; 0 leaves it unchanged
  paused: boolean;
}

export interface PlaybackState {
  sequence: number;
  frame: number;
  speedFactor: number;
  wantedSpeed: number;
  paused: boolean;
  requestSequence: number;
  epoch: number; // the seek epoch: changes whenever time does not follow on
  epochPublish: number; // the publish count of the epoch's first frame
}

export interface AssetAnswer {
  requestSequence: number;
  status: number; // AssetStatus
  byteLength: number;
  dataOffset: number; // from the block's start
}

// Where the engine's memory is now: a wasm memory's buffer grows (and is a new
// object after growing), and assets live outside the block.
export interface MemorySource {
  readonly buffer: ArrayBufferLike;
}

export interface CameraState {
  position: Float32Array; // 3
  target: Float32Array; // 3
  fovY: number;
}

export interface CameraEcho extends CameraState {
  sequence: number;
  frame: number;
  inputSequence: number;
}

// The records of one frame, in the renderer's own memory.
export class FrameCopy extends RecordCopy {
  frame = -1;
  published = 0; // which publish it was (the header's publishCount then)
  unitCount = 0;
  piecesWritten = 0; // piece records the engine side wrote for this frame
  pieceUnitsWritten = 0;
  eventsEnd = 0; // the event ring's count once the frame's events were written
  projectilesWritten = 0;

  constructor(slots = MIN_SLOTS) {
    super(UNIT_RECORD_WORDS, slots);
  }

  /** One above the largest unit id among the records read. */
  idLimit(): number {
    let limit = 0;
    for (let r = 0; r < this.unitCount; r++)
      limit = Math.max(limit, (this.words[r * UNIT_RECORD_WORDS + UnitWord.id] as number) + 1);
    return limit;
  }
}

// The builders at work in one frame, in the renderer's own memory.
export class BuilderCopy extends RecordCopy {
  frame = -1;
  count = 0;

  constructor(slots = MIN_SLOTS) {
    super(BUILDER_RECORD_WORDS, slots);
  }
}

// One unit's piece records, in the renderer's own memory.
export class PieceCopy {
  readonly words: Uint32Array;
  sequence = 0;
  frame = -1;
  count = 0;
  unitDefId = 0;

  constructor(maxPieces = MAX_PIECES) {
    this.words = new Uint32Array(maxPieces * PIECE_RECORD_WORDS);
  }
}

const MAX_TRIES = 4;

// Where a table's header says how many records it holds and where they are.
interface RecordsHeader {
  count: number;
  recordBytes: number;
  recordsOffset: number;
}
const MAX_PIECES = 1024;

/** Where a running engine's block and the live channels beside it lie in its memory. */
export interface LiveAddresses {
  block: number;
  commands: number;
  answers: number;
  ui: number;
}

/**
 * The addresses the engine's locator gives, or null while the block is not published.
 * Throws when there is no locator, or one of another live version (an engine built
 * for another page).
 */
export function locate(buffer: ArrayBufferLike, locatorAddress: number): LiveAddresses | null {
  const view = new DataView(buffer, locatorAddress, Locator.bytes);
  checkLocator(view, locatorAddress);
  const block = Number(view.getBigUint64(Locator.blockAddress, true));
  if (block === 0) return null;
  return {
    block,
    commands: Number(view.getBigUint64(Locator.commandsAddress, true)),
    answers: Number(view.getBigUint64(Locator.answersAddress, true)),
    ui: Number(view.getBigUint64(Locator.uiAddress, true)),
  };
}

function checkLocator(view: DataView, at: number): void {
  if (view.getUint32(Locator.magic, true) !== MAGIC)
    throw new Error(`no render interface locator at ${at}`);
  const version = view.getUint32(Locator.version, true);
  if (version !== LIVE_VERSION)
    throw new Error(`the engine's live version is ${version}; this page reads ${LIVE_VERSION}`);
}

export class InterfaceReader {
  readonly maxUnits: number;
  readonly capacity: number;
  readonly heightmapWidth: number;
  readonly heightmapHeight: number;
  readonly squareSize: number;
  private readonly u32: Uint32Array;
  private readonly i32: Int32Array;
  private readonly f32: Float32Array;
  private readonly slotWords: number[];
  private readonly pieceDirectory: number; // word index of the directory
  private readonly piecePool: number; // word index of the pool
  private readonly pieceCapacity: number;
  private readonly projectiles: number; // word index of the projectile table
  private readonly projectileRecords: number;
  readonly projectileCapacity: number;
  private readonly events: number; // word index of the event ring
  private readonly eventRecords: number;
  readonly eventCapacity: number;
  private readonly features: number; // word index of the feature table
  private readonly featureRecords: number;
  readonly featureCapacity: number;
  private readonly cameraIn: number;
  private readonly cameraEchoAt: number;
  private readonly buffer: ArrayBufferLike;
  private readonly blockOffset: number;
  private readonly memory: MemorySource;
  private cameraSequence = 0;
  private viewRequestSequence = 0;
  private detailsRequestSequence = 0;
  private ordersRequestSequence = 0;
  private playbackSequence = 0;
  private assetSequence = 0;

  // blockOffset: where the block starts in buffer (4-byte aligned); memory: where
  // to find the buffer later, if it can grow (the engine's WebAssembly.Memory).
  constructor(buffer: ArrayBufferLike, blockOffset: number, memory: MemorySource = { buffer }) {
    this.buffer = buffer;
    this.blockOffset = blockOffset;
    this.memory = memory;
    const header = new DataView(buffer, blockOffset, 128);
    checkHeader(header);
    const blockBytes = header.getUint32(Header.blockBytes, true);
    this.u32 = new Uint32Array(buffer, blockOffset, blockBytes / 4);
    this.i32 = new Int32Array(buffer, blockOffset, blockBytes / 4);
    this.f32 = new Float32Array(buffer, blockOffset, blockBytes / 4);
    this.maxUnits = this.word(Header.maxUnits);
    this.capacity = this.word(Header.frameSlotCapacity);
    this.heightmapWidth = this.word(Header.heightmapWidth);
    this.heightmapHeight = this.word(Header.heightmapHeight);
    this.squareSize = this.f32[Header.squareSize / 4];
    const first = this.word(Header.frameSlotOffset) / 4;
    const stride = this.word(Header.frameSlotBytes) / 4;
    this.slotWords = Array.from(
      { length: this.word(Header.frameSlotCount) },
      (_, i) => first + i * stride,
    );
    this.pieceDirectory = this.word(Header.pieceDirectoryOffset) / 4;
    this.piecePool = this.word(Header.piecePoolOffset) / 4;
    this.pieceCapacity = this.word(Header.piecePoolCapacity);
    this.projectiles = this.word(Header.projectilesOffset) / 4;
    this.projectileRecords =
      this.projectiles + this.u32[this.projectiles + ProjectileTable.recordsOffset / 4] / 4;
    this.projectileCapacity = this.u32[this.projectiles + ProjectileTable.capacity / 4];
    this.events = this.word(Header.eventsOffset) / 4;
    this.eventRecords = this.events + this.u32[this.events + EventRing.recordsOffset / 4] / 4;
    this.eventCapacity = this.u32[this.events + EventRing.capacity / 4];
    this.features = this.word(Header.featuresOffset) / 4;
    this.featureRecords =
      this.features + this.u32[this.features + FeatureTable.recordsOffset / 4] / 4;
    this.featureCapacity = this.u32[this.features + FeatureTable.capacity / 4];
    this.cameraIn = this.word(Header.cameraInOffset) / 4;
    this.cameraEchoAt = this.word(Header.cameraEchoOffset) / 4;
  }

  get running(): boolean {
    return Atomics.load(this.u32, Header.state / 4) === State.Running;
  }

  get publishCount(): number {
    return Atomics.load(this.u32, Header.publishCount / 4);
  }

  // The simulation frame of the latest published frame (0 before the first).
  latestFrame(): number {
    const published = this.publishCount;
    if (published === 0) return 0;
    const slot = this.slotWords[(published - 1) % this.slotWords.length] as number;
    return this.i32[slot + FrameSlot.frame / 4] as number;
  }

  // The heightmap, in place: heightmapHeight rows of heightmapWidth heights.
  heights(): Float32Array {
    const offset = this.blockOffset + this.word(Header.heightmapOffset);
    return new Float32Array(this.buffer, offset, this.heightmapWidth * this.heightmapHeight);
  }

  // Copies the latest complete frame into `into` if it is newer than the one
  // there. Returns whether it did.
  readLatest(into: FrameCopy): boolean {
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
      const published = this.publishCount;
      if (published === 0) return false;
      const slot = this.slotWords[(published - 1) % this.slotWords.length];
      const before = Atomics.load(this.u32, slot + FrameSlot.sequence / 4);
      if ((before & 1) !== 0) continue;
      if (published === into.published) return false;
      const frame = this.i32[slot + FrameSlot.frame / 4];
      const count = Math.min(this.u32[slot + FrameSlot.unitCount / 4], this.capacity);
      into.reserve(count);
      const piecesWritten = this.u32[slot + FrameSlot.piecesWritten / 4] as number;
      const pieceUnitsWritten = this.u32[slot + FrameSlot.pieceUnitsWritten / 4] as number;
      const eventsEnd = this.u32[slot + FrameSlot.eventsEnd / 4] as number;
      const projectilesWritten = this.u32[slot + FrameSlot.projectilesWritten / 4] as number;
      const records = slot + this.u32[slot + FrameSlot.recordsOffset / 4] / 4;
      copyWords(this.u32, records, into.words, count * UNIT_RECORD_WORDS);
      if (Atomics.load(this.u32, slot + FrameSlot.sequence / 4) !== before) continue;
      into.frame = frame;
      into.published = published;
      into.unitCount = count;
      into.piecesWritten = piecesWritten;
      into.pieceUnitsWritten = pieceUnitsWritten;
      into.eventsEnd = eventsEnd;
      into.projectilesWritten = projectilesWritten;
      return true;
    }
    return false;
  }

  // Writes the renderer's camera for the engine side (sequence-locked).
  writeCamera(camera: CameraState): void {
    const at = this.cameraIn;
    Atomics.store(this.u32, at, ++this.cameraSequence); // odd: writing
    writeVec3(this.f32, at + Camera.position / 4, camera.position);
    writeVec3(this.f32, at + Camera.target / 4, camera.target);
    this.f32[at + Camera.fovY / 4] = camera.fovY;
    Atomics.store(this.u32, at, ++this.cameraSequence); // even: complete
  }

  get cameraWritten(): number {
    return this.cameraSequence;
  }

  // The engine side's echo of the last camera it read; false if it is being written.
  readCameraEcho(into: CameraEcho): boolean {
    const at = this.cameraEchoAt;
    const before = Atomics.load(this.u32, at);
    if ((before & 1) !== 0) return false;
    into.sequence = before;
    into.frame = this.i32[at + Camera.frame / 4];
    into.inputSequence = this.u32[at + Camera.inputSequence / 4];
    readVec3(this.f32, at + Camera.position / 4, into.position);
    readVec3(this.f32, at + Camera.target / 4, into.target);
    into.fovY = this.f32[at + Camera.fovY / 4];
    return Atomics.load(this.u32, at) === before;
  }

  // ---- the map, the tables, playback and assets ----

  // The map's description (written once, before the block runs).
  mapInfo(): MapInfoRecord {
    const at = this.blockOffset + this.word(Header.mapInfoOffset);
    return parseMapInfo(new Uint8Array(this.buffer, at, 256).slice());
  }

  // The map's light for models (written once, with the map's description).
  lighting(): LightingRecord {
    const at = this.blockOffset + this.word(Header.lightingOffset);
    return parseLighting(new Uint8Array(this.buffer, at, Lighting.bytes).slice());
  }

  // The map's ground textures and light (written once, with the map's
  // description); null when the block holds none.
  ground(): GroundRecord | null {
    const offset = this.word(Header.groundOffset);
    if (offset === 0) return null;
    const at = this.blockOffset + offset;
    return parseGround(new Uint8Array(this.buffer, at, Ground.bytes).slice());
  }

  // The map's water terms (written once, with the map's description); null
  // when the block holds none.
  water(): MapTerms | null {
    const offset = this.word(Header.waterOffset);
    if (offset === 0) return null;
    const at = this.blockOffset + offset;
    return parseWater(new Uint8Array(this.buffer, at, Water.bytes).slice());
  }

  // A table's sequence: it changes whenever a record of the table changes.
  get unitDefsSequence(): number {
    return Atomics.load(this.u32, this.word(Header.unitDefsOffset) / 4);
  }

  // Records in the unit definition table (highest id + 1); fixed for the block.
  get unitDefCount(): number {
    return this.u32[(this.word(Header.unitDefsOffset) + Table.count) / 4];
  }

  get teamsSequence(): number {
    return Atomics.load(this.u32, this.word(Header.teamsOffset) / 4);
  }

  // The tables, or null if they are being written (try again next frame).
  readUnitDefs(): UnitDefInfo[] | null {
    const bytes = this.copyTable(this.word(Header.unitDefsOffset));
    return bytes && parseUnitDefs(bytes);
  }

  readTeams(): TeamInfo[] | null {
    const bytes = this.copyTable(this.word(Header.teamsOffset));
    return bytes && parseTeams(bytes);
  }

  // Asks the engine side for a playback speed and pause state.
  writePlayback(playback: Playback): void {
    const at = this.word(Header.playbackInOffset) / 4;
    Atomics.store(this.u32, at, ++this.playbackSequence);
    this.f32[at + PlaybackRequest.speed / 4] = playback.speed;
    this.u32[at + PlaybackRequest.paused / 4] = playback.paused ? 1 : 0;
    Atomics.store(this.u32, at, ++this.playbackSequence);
  }

  get playbackWritten(): number {
    return this.playbackSequence;
  }

  // The engine side's playback state; false if it was being written each time
  // it was tried (then `into` is left as it was).
  readPlayback(into: PlaybackState): boolean {
    const at = this.word(Header.playbackStatusOffset) / 4;
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
      const before = Atomics.load(this.u32, at);
      if ((before & 1) !== 0) continue;
      const frame = this.i32[at + PlaybackStatus.frame / 4] as number;
      const speedFactor = this.f32[at + PlaybackStatus.speedFactor / 4] as number;
      const wantedSpeed = this.f32[at + PlaybackStatus.wantedSpeed / 4] as number;
      const paused = this.u32[at + PlaybackStatus.paused / 4] !== 0;
      const requestSequence = this.u32[at + PlaybackStatus.requestSequence / 4] as number;
      const epoch = this.u32[at + PlaybackStatus.epoch / 4] as number;
      const epochPublish = this.u32[at + PlaybackStatus.epochPublish / 4] as number;
      if (Atomics.load(this.u32, at) !== before) continue;
      into.sequence = before;
      into.frame = frame;
      into.speedFactor = speedFactor;
      into.wantedSpeed = wantedSpeed;
      into.paused = paused;
      into.requestSequence = requestSequence;
      into.epoch = epoch;
      into.epochPublish = epochPublish;
      return true;
    }
    return false;
  }

  // Asks for the bytes of `path` in the engine's archives; returns the request's
  // sequence, which the answer carries.
  requestAsset(path: string): number {
    const at = this.word(Header.assetRequestOffset);
    const encoded = new TextEncoder().encode(path);
    if (encoded.length >= AssetRequest.pathBytes) throw new Error(`asset path too long: ${path}`);
    Atomics.store(this.u32, at / 4, ++this.assetSequence);
    const field = new Uint8Array(
      this.buffer,
      this.blockOffset + at + AssetRequest.path,
      AssetRequest.pathBytes,
    );
    field.fill(0);
    field.set(encoded);
    Atomics.store(this.u32, at / 4, ++this.assetSequence);
    return this.assetSequence;
  }

  // The engine side's latest answer, or null while it is being written.
  readAssetAnswer(): AssetAnswer | null {
    const at = this.word(Header.assetResponseOffset);
    const before = Atomics.load(this.u32, at / 4);
    if ((before & 1) !== 0) return null;
    const view = new DataView(this.buffer, this.blockOffset + at, 32);
    const answer = {
      requestSequence: view.getUint32(AssetResponse.requestSequence, true),
      status: view.getUint32(AssetResponse.status, true),
      byteLength: view.getUint32(AssetResponse.byteLength, true),
      dataOffset: Number(view.getBigInt64(AssetResponse.dataOffset, true)),
    };
    return Atomics.load(this.u32, at / 4) === before ? answer : null;
  }

  // A copy of an answer's bytes; tells the engine side it may free them.
  assetBytes(answer: AssetAnswer): Uint8Array {
    const start = this.blockOffset + answer.dataOffset;
    const bytes = new Uint8Array(this.memory.buffer, start, answer.byteLength).slice();
    this.releaseAsset(answer.requestSequence);
    return bytes;
  }

  // The answer to request `sequence` is no longer needed (one word, no lock).
  releaseAsset(sequence: number): void {
    const at = this.word(Header.assetRequestOffset) / 4 + AssetRequest.releasedSequence / 4;
    Atomics.store(this.u32, at, sequence);
  }

  // ---- pieces ----

  // The sequence of unit `id`'s piece entry: it changes whenever the unit's
  // pieces are written; odd while they are being written; 0 if never written.
  pieceSequence(id: number): number {
    return Atomics.load(this.u32, this.pieceDirectory + id * (PieceEntry.bytes / 4));
  }

  // Copies unit `id`'s piece records into `into`; false if they are being
  // written (try again next frame) or do not fit.
  readPieces(id: number, into: PieceCopy): boolean {
    const at = this.pieceDirectory + id * (PieceEntry.bytes / 4);
    const before = Atomics.load(this.u32, at);
    if ((before & 1) !== 0) return false;
    const first = this.u32[at + PieceEntry.firstRecord / 4] as number;
    const countDef = this.u32[at + PieceEntry.countDef / 4] as number;
    const count = countDef & 0xffff;
    if (count * PIECE_RECORD_WORDS > into.words.length || first + count > this.pieceCapacity) {
      return false;
    }
    into.frame = this.i32[at + PieceEntry.frame / 4] as number;
    copyWords(
      this.u32,
      this.piecePool + first * PIECE_RECORD_WORDS,
      into.words,
      count * PIECE_RECORD_WORDS,
    );
    if (Atomics.load(this.u32, at) !== before) return false;
    into.sequence = before;
    into.count = count;
    into.unitDefId = countDef >>> 16;
    return true;
  }

  // ---- weapons, projectiles and events ----

  get weaponDefsSequence(): number {
    return Atomics.load(this.u32, this.word(Header.weaponDefsOffset) / 4);
  }

  readWeaponDefs(): WeaponDefInfo[] | null {
    const bytes = this.copyTable(this.word(Header.weaponDefsOffset));
    return bytes && parseWeaponDefs(bytes);
  }

  // Copies every projectile slot whose sequence changed since the last call
  // into `into` and lists them in into.changed. A slot being written is left
  // for the next call; slots above the table's end count as emptied.
  readProjectiles(into: ProjectileCopy): number {
    const end = Math.min(
      Atomics.load(this.u32, this.projectiles + ProjectileTable.slotsInUse / 4),
      this.projectileCapacity,
    );
    into.reserve(end);
    into.changedCount = 0;
    for (let slot = end; slot < into.slotsInUse; slot++) this.emptySlot(into, slot);
    for (let slot = 0; slot < end; slot++) {
      const at = this.projectileRecords + slot * PROJECTILE_RECORD_WORDS;
      const before = Atomics.load(this.u32, at);
      if (before === into.sequences[slot] || (before & 1) !== 0) continue;
      const to = slot * PROJECTILE_RECORD_WORDS;
      copyWords(this.u32, at, into.words, PROJECTILE_RECORD_WORDS, to);
      if (Atomics.load(this.u32, at) !== before) continue;
      into.sequences[slot] = before;
      into.changed[into.changedCount++] = slot;
    }
    into.slotsInUse = end;
    return into.changedCount;
  }

  // ---- terrain ----

  // The terrain log's count of rectangles logged so far.
  get terrainWritten(): number {
    return Atomics.load(this.u32, (this.word(Header.terrainOffset) + TerrainLog.written) / 4);
  }

  // A copy of the heightmap as it is now, and the log's count as of before the
  // copy (rectangles logged meanwhile are copied again by readTerrain).
  terrainCopy(): TerrainCopy {
    const read = this.terrainWritten;
    const copy = new TerrainCopyOf(
      this.heights().slice(),
      this.heightmapWidth,
      this.heightmapHeight,
    );
    copy.read = read;
    return copy;
  }

  // Copies the heights of the rectangles logged since the last call into
  // `into` (all of them if the log no longer holds every one) and notes each
  // as a change; false if nothing was new or the engine side was writing
  // (copied again next time). `shown` says which of them to copy now; `lost`
  // tells it that the log no longer holds every one.
  readTerrain(
    into: TerrainCopy,
    shown: (rects: TerrainRect[], lost: boolean) => TerrainRect[] = (rects) => rects,
  ): boolean {
    const log = this.word(Header.terrainOffset) / 4;
    const sequence = Atomics.load(this.u32, log + TerrainLog.sequence / 4);
    if ((sequence & 1) !== 0) return false;
    const written = this.u32[log + TerrainLog.written / 4] as number;
    const missed = (written - into.read) >>> 0;
    if (missed === 0) return false;
    const capacity = this.u32[log + TerrainLog.capacity / 4] as number;
    const records = log + (this.u32[log + TerrainLog.recordsOffset / 4] as number) / 4;
    const lost = missed > capacity;
    const rects = shown(
      lost ? [into.all] : this.terrainRects(records, capacity, into.read, written),
      lost,
    );
    const heights = this.heights();
    for (const r of rects) copyRect(heights, into.heights, into.width, r);
    if (Atomics.load(this.u32, log + TerrainLog.sequence / 4) !== sequence) return false;
    into.read = written;
    for (const r of rects) into.changed(r);
    return true;
  }

  // Copies the heights of `rects` as they are now into `into`, noting each as a change. (What the
  // engine side is writing meanwhile is logged, and read then.)
  copyTerrain(into: TerrainCopy, rects: readonly TerrainRect[]): void {
    const heights = this.heights();
    for (const r of rects) {
      copyRect(heights, into.heights, into.width, r);
      into.changed(r);
    }
  }

  private terrainRects(records: number, capacity: number, from: number, to: number): TerrainRect[] {
    const out: TerrainRect[] = [];
    for (let n = from; n !== to; n = (n + 1) >>> 0) {
      const at = records + (n % capacity) * (TerrainChange.bytes / 4);
      const first = this.u32[at + TerrainChange.x1 / 4] as number;
      const last = this.u32[at + TerrainChange.x2 / 4] as number;
      out.push({ x1: first & 0xffff, z1: first >>> 16, x2: last & 0xffff, z2: last >>> 16 });
    }
    return out;
  }

  // Copies the events published since the last call (at most into.capacity, the
  // latest ones) into `into`, in order; events overwritten before they were
  // copied are counted in into.lost. The first call starts at what the ring holds.
  readEvents(into: EventCopy): number {
    const ring = this.events;
    const written = Atomics.load(this.u32, ring + EventRing.written / 4);
    const window = Math.min(into.capacity, this.eventCapacity);
    let from = into.next < 0 ? Math.max(0, written - this.eventCapacity) : into.next;
    if (written - from > window) {
      if (into.next >= 0) into.lost += written - window - from;
      from = written - window;
    }
    for (let n = from; n < written; n++) {
      const at = this.eventRecords + (n % this.eventCapacity) * EVENT_RECORD_WORDS;
      copyWords(this.u32, at, into.words, EVENT_RECORD_WORDS, (n - from) * EVENT_RECORD_WORDS);
    }
    const reserved = Atomics.load(this.u32, ring + EventRing.reserved / 4);
    const overwritten = Math.max(0, reserved - this.eventCapacity - from);
    into.count = written - from;
    if (overwritten > 0) this.dropFirst(into, Math.min(overwritten, into.count));
    into.next = written;
    return into.count;
  }

  // ---- features ----

  // Records in the feature definition table (highest id + 1); fixed for the block.
  get featureDefCount(): number {
    return this.u32[(this.word(Header.featureDefsOffset) + Table.count) / 4];
  }

  get featureDefsSequence(): number {
    return Atomics.load(this.u32, this.word(Header.featureDefsOffset) / 4);
  }

  readFeatureDefs(): FeatureDefInfo[] | null {
    const bytes = this.copyTable(this.word(Header.featureDefsOffset));
    return bytes && parseFeatureDefs(bytes);
  }

  // Copies the feature slots that changed since the last call into `into` and
  // lists them in into.changed. Nothing to do while the table's write count is
  // unchanged. Otherwise only the slots named by the Feature events in `events`
  // (the events this reader just read) are looked at; every slot is, the first
  // time and whenever the reader lost events. A slot being written is left for
  // the next scan.
  readFeatures(into: FeatureCopy, events: EventCopy): number {
    into.changedCount = 0;
    const writes = Atomics.load(this.u32, this.features + FeatureTable.writes / 4);
    const scan = into.writes < 0 || events.lost !== into.lostEvents;
    if (writes === into.writes && !scan) return 0;
    let complete = true;
    if (scan) {
      const limit = this.featureLimit();
      into.reserve(limit);
      for (let id = 0; id < limit; id++) complete = this.copyFeature(into, id) && complete;
      into.scans++;
    } else {
      for (let e = 0; e < events.count; e++) {
        const at = e * EVENT_RECORD_WORDS;
        if (((events.words[at + EventWord.typeKindWeapon] as number) & 0xff) !== EventType.Feature)
          continue;
        const id = events.words[at + EventWord.unitId] as number;
        if (id >= this.featureCapacity) continue;
        into.reserve(id + 1);
        complete = this.copyFeature(into, id) && complete;
      }
    }
    into.lostEvents = events.lost;
    into.writes = complete ? writes : -1; // a slot being written: scan again next time
    return into.changedCount;
  }

  // One above the highest feature slot that was ever written (0 if none).
  private featureLimit(): number {
    let id = this.featureCapacity;
    while (
      id > 0 &&
      Atomics.load(this.u32, this.featureRecords + (id - 1) * FEATURE_RECORD_WORDS) === 0
    )
      id--;
    return id;
  }

  // Copies feature slot `id` if its sequence changed; false if it was being written.
  private copyFeature(into: FeatureCopy, id: number): boolean {
    const at = this.featureRecords + id * FEATURE_RECORD_WORDS;
    const before = Atomics.load(this.u32, at);
    if (before === into.sequences[id]) return true;
    if ((before & 1) !== 0) return false;
    copyWords(this.u32, at, into.words, FEATURE_RECORD_WORDS, id * FEATURE_RECORD_WORDS);
    if (Atomics.load(this.u32, at) !== before) return false;
    into.sequences[id] = before;
    into.changed[into.changedCount++] = id;
    return true;
  }

  private dropFirst(into: EventCopy, n: number): void {
    into.words.copyWithin(0, n * EVENT_RECORD_WORDS, into.count * EVENT_RECORD_WORDS);
    into.count -= n;
    into.lost += n;
  }

  private emptySlot(into: ProjectileCopy, slot: number): void {
    const flags = slot * PROJECTILE_RECORD_WORDS + ProjectileWord.flags;
    if ((into.words[flags] & ProjectileFlags.Live) === 0) return;
    into.words[flags] = 0;
    into.sequences[slot] = 0;
    into.changed[into.changedCount++] = slot;
  }

  // ---- icon types and builders ----

  get iconTypesSequence(): number {
    return Atomics.load(this.u32, this.word(Header.iconTypesOffset) / 4);
  }

  readIconTypes(): IconTypeInfo[] | null {
    const bytes = this.copyTable(this.word(Header.iconTypesOffset));
    return bytes && parseIconTypes(bytes);
  }

  get builderCapacity(): number {
    return this.u32[(this.word(Header.buildersOffset) + BuilderList.capacity) / 4] as number;
  }

  // Copies the builder list into `into` (at most what it holds); false if it is
  // being written (try again next frame).
  readBuilders(into: BuilderCopy): boolean {
    const at = this.word(Header.buildersOffset) / 4;
    const before = Atomics.load(this.u32, at);
    if ((before & 1) !== 0) return false;
    const records = at + (this.u32[at + BuilderList.recordsOffset / 4] as number) / 4;
    const count = Math.min(this.u32[at + BuilderList.count / 4] as number, this.builderCapacity);
    into.reserve(count);
    const frame = this.i32[at + BuilderList.frame / 4] as number;
    copyWords(this.u32, records, into.words, count * BUILDER_RECORD_WORDS);
    if (Atomics.load(this.u32, at) !== before) return false;
    into.count = count;
    into.frame = frame;
    return true;
  }

  // ---- teams, players, the view and details ----

  /** The team states, or null while they are being written. */
  readTeamStates(): TeamStates | null {
    const bytes = this.copyTable(this.word(Header.teamStatesOffset), TeamStatesLayout);
    return bytes && parseTeamStates(bytes);
  }

  /** The teams' running statistics, or null while they are being written. */
  readTeamStatistics(): TeamStatistics | null {
    const offset = this.word(Header.teamStatisticsOffset);
    if (offset === 0) return null;
    const bytes = this.copyTable(offset, TeamStatisticsLayout);
    return bytes && parseTeamStatistics(bytes);
  }

  /** The game event log's records from index `from` on, or null while it is being written. */
  readGameEvents(from: number): GameEventLog | null {
    const offset = this.word(Header.gameEventsOffset);
    if (offset === 0) return null;
    const at = offset / 4;
    const bytes = this.copyLocked(at, () => {
      const count = this.u32[at + GameEvents.count / 4] as number;
      const first = this.u32[at + GameEvents.recordsOffset / 4] as number;
      const size = this.u32[at + GameEvents.recordBytes / 4] as number;
      const start = Math.min(from, count);
      const out = new Uint8Array(GameEvents.headerBytes + (count - start) * size);
      out.set(this.bytesAt(offset, GameEvents.headerBytes));
      out.set(
        this.bytesAt(offset + first + start * size, (count - start) * size),
        GameEvents.headerBytes,
      );
      return out;
    });
    return bytes && parseGameEvents(bytes, from);
  }

  get playersSequence(): number {
    return Atomics.load(this.u32, this.word(Header.playersOffset) / 4);
  }

  readPlayers(): PlayerInfo[] | null {
    const bytes = this.copyTable(this.word(Header.playersOffset));
    return bytes && parsePlayers(bytes);
  }

  /** Asks for an ally team's view (NO_ALLY_TEAM: the full view). */
  writeViewRequest(allyTeam: number): number {
    const at = this.word(Header.viewRequestOffset) / 4;
    this.viewRequestSequence += 2;
    const sequence = this.viewRequestSequence;
    Atomics.store(this.u32, at, sequence - 1);
    this.i32[at + ViewRequestLayout.allyTeam / 4] = allyTeam;
    Atomics.store(this.u32, at, sequence);
    return sequence;
  }

  /** The view's grid size (fixed for the block): width, height, cell size in elmos. */
  viewGrid(): { width: number; height: number; cellSize: number } {
    const at = this.word(Header.viewOffset) / 4;
    return {
      width: this.u32[at + ViewStatus.gridWidth / 4] as number,
      height: this.u32[at + ViewStatus.gridHeight / 4] as number,
      cellSize: this.f32[at + ViewStatus.gridCellSize / 4] as number,
    };
  }

  /** Copies what changed of the view into `into`; returns whether anything did. */
  readView(into: ViewCopy): boolean {
    const view = this.word(Header.viewOffset) / 4;
    let changed = this.readViewStatus(view, into);
    changed = this.readUnitFlags(this.partAt(view, ViewStatus.unitFlagsOffset), into) || changed;
    changed = this.readGrid(this.partAt(view, ViewStatus.gridOffset), into) || changed;
    return this.readRadarErrors(this.partAt(view, ViewStatus.radarOffset), into) || changed;
  }

  /** Asks for unit `unitId`'s details (NO_UNIT: none). */
  requestDetails(unitId: number): number {
    const at = this.word(Header.detailsRequestOffset) / 4;
    this.detailsRequestSequence += 2;
    const sequence = this.detailsRequestSequence;
    Atomics.store(this.u32, at, sequence - 1);
    this.u32[at + DetailsRequestLayout.unitId / 4] = unitId;
    Atomics.store(this.u32, at, sequence);
    return sequence;
  }

  /** Asks for the orders of the first `count` units of `units` (0: none). */
  requestOrders(units: { idAt(i: number): number }, count: number): number {
    const at = this.word(Header.ordersRequestOffset) / 4;
    this.ordersRequestSequence += 2;
    const sequence = this.ordersRequestSequence;
    const n = Math.min(count, MAX_ORDER_UNITS);
    Atomics.store(this.u32, at, sequence - 1);
    this.u32[at + OrdersRequest.count / 4] = n;
    for (let i = 0; i < n; i++) this.u32[at + OrdersRequest.unitIds / 4 + i] = units.idAt(i);
    Atomics.store(this.u32, at, sequence);
    return sequence;
  }

  get ordersSequence(): number {
    return Atomics.load(this.u32, this.word(Header.ordersOffset) / 4);
  }

  /** Copies the orders answer's words into `into` (the answer's size) without allocating; false while it is being written. */
  readOrdersInto(into: Uint32Array): boolean {
    const at = this.word(Header.ordersOffset) / 4;
    const before = Atomics.load(this.u32, at);
    if ((before & 1) !== 0) return false;
    for (let k = 0; k < into.length; k++) into[k] = this.u32[at + k] as number;
    return Atomics.load(this.u32, at) === before;
  }

  /** The latest details answer, or null if there is none or it is being written. */
  readDetails(): UnitDetails | null {
    const offset = this.word(Header.detailsOffset);
    const bytes = this.copyLocked(offset / 4, () => this.bytesAt(offset, DetailsLayout.bytes));
    if (!bytes || new DataView(bytes.buffer).getUint32(DetailsLayout.status, true) === 0)
      return null;
    return parseDetails(bytes);
  }

  // The word index of a view part, from its offset field in the view.
  private partAt(view: number, field: number): number {
    return view + (this.u32[view + field / 4] as number) / 4;
  }

  private readViewStatus(view: number, into: ViewCopy): boolean {
    const before = Atomics.load(this.u32, view);
    if ((before & 1) !== 0 || before === into.statusSequence) return false;
    const allyTeam = this.i32[view + ViewStatus.allyTeam / 4] as number;
    const since = this.i32[view + ViewStatus.sinceFrame / 4] as number;
    if (Atomics.load(this.u32, view) !== before) return false;
    into.allyTeam = allyTeam;
    into.sinceFrame = since;
    into.statusSequence = before;
    return true;
  }

  private readUnitFlags(at: number, into: ViewCopy): boolean {
    const before = this.partToRead(at, into.flagsSequence);
    if (before === 0) return false;
    const frame = this.i32[at + ViewPart.frame / 4] as number;
    const allyTeam = this.i32[at + ViewPart.allyTeam / 4] as number;
    // a view of the block: the copy is `set`'s
    into.flags.set(
      new Uint8Array(
        this.buffer,
        this.blockOffset + at * 4 + ViewPart.bytes,
        Math.min(into.flags.length, this.maxUnits),
      ),
    );
    if (!this.partHolds(at, before)) return false;
    into.flagsFrame = frame;
    into.flagsAllyTeam = allyTeam;
    into.flagsSequence = before;
    return true;
  }

  private readGrid(at: number, into: ViewCopy): boolean {
    const before = this.partToRead(at, into.gridSequence);
    if (before === 0) return false;
    const frame = this.i32[at + ViewPart.frame / 4] as number;
    const allyTeam = this.i32[at + ViewPart.allyTeam / 4] as number;
    const bytes = this.blockOffset + at * 4 + ViewPart.bytes;
    into.nextGrid.set(new Uint8Array(this.buffer, bytes, into.nextGrid.length));
    if (!this.partHolds(at, before)) return false;
    into.gridFrame = frame;
    into.gridAllyTeam = allyTeam;
    into.takeGrid();
    into.gridSequence = before;
    return true;
  }

  private readRadarErrors(at: number, into: ViewCopy): boolean {
    const before = this.partToRead(at, into.radarSequence);
    if (before === 0) return false;
    const frame = this.i32[at + ViewPart.frame / 4] as number;
    const allyTeam = this.i32[at + ViewPart.allyTeam / 4] as number;
    const count = Math.min(this.u32[at + ViewPart.count / 4] as number, into.radarStamp.length);
    const stamp = into.radarCopies + 1;
    const records = at + ViewPart.bytes / 4;
    for (let r = 0; r < count; r++) {
      const w = records + r * RADAR_ERROR_RECORD_WORDS;
      const id = this.u32[w] as number;
      if (id >= into.radarStamp.length) continue;
      into.radarStamp[id] = stamp;
      into.radarErrors[id * 3] = this.f32[w + 1] as number;
      into.radarErrors[id * 3 + 1] = this.f32[w + 2] as number;
      into.radarErrors[id * 3 + 2] = this.f32[w + 3] as number;
    }
    if (!this.partHolds(at, before)) return false;
    into.radarFrame = frame;
    into.radarAllyTeam = allyTeam;
    into.radarCount = count;
    into.radarCopies = stamp;
    into.radarSequence = before;
    return true;
  }

  // A view part's sequence if it is stable and not the one already copied
  // (`known`), else 0: nothing to copy.
  private partToRead(at: number, known: number): number {
    const before = Atomics.load(this.u32, at);
    return (before & 1) !== 0 || before === known ? 0 : before;
  }

  // Whether the part's sequence is still `before`, that is, the copy is whole.
  private partHolds(at: number, before: number): boolean {
    return Atomics.load(this.u32, at) === before;
  }

  // Bytes of the block, copied out.
  private bytesAt(offset: number, length: number): Uint8Array {
    return new Uint8Array(this.buffer, this.blockOffset + offset, length).slice();
  }

  // A copy taken between two equal, even loads of the sequence at word `at`.
  private copyLocked(at: number, copy: () => Uint8Array): Uint8Array | null {
    const before = Atomics.load(this.u32, at);
    if ((before & 1) !== 0) return null;
    const bytes = copy();
    return Atomics.load(this.u32, at) === before ? bytes : null;
  }

  // A table (its header and records), or null while it is being written.
  private copyTable(offset: number, header: RecordsHeader = Table): Uint8Array | null {
    const at = offset / 4;
    return this.copyLocked(at, () => {
      const count = this.u32[at + header.count / 4] as number;
      const size = this.u32[at + header.recordBytes / 4] as number;
      const first = this.u32[at + header.recordsOffset / 4] as number;
      return this.bytesAt(offset, first + count * size);
    });
  }

  private word(byteOffset: number): number {
    return this.u32[byteOffset / 4];
  }

  // ---- sounds ----

  // The sound item table (written once at the start); null while it is being written.
  readSoundItems(): SoundItemInfo[] | null {
    const bytes = this.copyTable(this.word(Header.soundItemsOffset));
    return bytes && parseSoundItems(bytes);
  }
}

function checkHeader(header: DataView): void {
  const magic = header.getUint32(Header.magic, true);
  const version = header.getUint32(Header.version, true);
  if (magic !== MAGIC)
    throw new Error(`not a render interface block (magic ${magic.toString(16)})`);
  if (version !== LAYOUT_VERSION)
    throw new Error(`render interface layout version ${version}, expected ${LAYOUT_VERSION}`);
}

function copyWords(
  from: Uint32Array,
  start: number,
  to: Uint32Array,
  count: number,
  toStart = 0,
): void {
  for (let i = 0; i < count; i++) to[toStart + i] = from[start + i];
}

function writeVec3(to: Float32Array, at: number, v: Float32Array): void {
  to[at] = v[0];
  to[at + 1] = v[1];
  to[at + 2] = v[2];
}

function readVec3(from: Float32Array, at: number, out: Float32Array): void {
  out[0] = from[at];
  out[1] = from[at + 1];
  out[2] = from[at + 2];
}

/** A playback state before anything was read. */
export function newPlaybackState(): PlaybackState {
  return {
    sequence: 0,
    frame: -1,
    speedFactor: 0,
    wantedSpeed: 0,
    paused: false,
    requestSequence: 0,
    epoch: 0,
    epochPublish: 0,
  };
}

export function newCameraEcho(): CameraEcho {
  return {
    sequence: 0,
    frame: -1,
    inputSequence: 0,
    position: new Float32Array(3),
    target: new Float32Array(3),
    fovY: 0,
  };
}

// Rows z1..z2, columns x1..x2 of a row-major heightmap `width` wide, from `from` into `to`.
function copyRect(from: Float32Array, to: Float32Array, width: number, r: TerrainRect): void {
  for (let z = r.z1; z <= r.z2; z++)
    to.set(from.subarray(z * width + r.x1, z * width + r.x2 + 1), z * width + r.x1);
}
