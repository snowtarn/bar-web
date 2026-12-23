// The ground a team's view shows: changes out of its sight wait, but not over a switch of views,
// a jump in time or the map's full heights. On the conformance suite's dump, written to as the
// engine side writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import {
  Header,
  NO_ALLY_TEAM,
  TerrainChange,
  TerrainLog,
  ViewPart,
  ViewStatus,
} from "../reader/layout.ts";
import type { TerrainRect } from "../terrain/terrain-copy.ts";
import { FrameBuilder } from "./frame-builder.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);
const PIT = -500; // a height no map has
const CRATER: TerrainRect = { x1: 40, z1: 40, x2: 44, z2: 44 };

class Game {
  private readonly buffer: ArrayBuffer;
  private readonly u32: Uint32Array;
  private readonly reader: InterfaceReader;
  private readonly builder: FrameBuilder;

  constructor() {
    const bytes = gunzipSync(readFileSync(DUMP));
    this.buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    this.u32 = new Uint32Array(this.buffer);
    this.reader = new InterfaceReader(this.buffer, 0);
    this.builder = new FrameBuilder(this.reader);
    this.draw();
  }

  get all(): TerrainRect {
    return this.builder.terrain.all;
  }

  /** The height drawn in the crater's middle. */
  get shown(): number {
    return this.builder.terrain.heights[42 * this.builder.terrain.width + 42] as number;
  }

  draw(): void {
    this.builder.build(0, new OrbitCamera(), { width: 640, height: 360, pixelRatio: 1 });
  }

  /** `allyTeam`'s view, which sees nothing. */
  view(allyTeam: number): void {
    const view = this.u32[Header.viewOffset / 4] as number;
    this.write(view, () => {
      this.u32[(view + ViewStatus.allyTeam) / 4] = allyTeam;
    });
    if (allyTeam !== NO_ALLY_TEAM) this.grid(view, allyTeam);
    this.draw();
  }

  /** Digs `rect` out and logs it. */
  dig(rect: TerrainRect): void {
    const { width } = this.builder.terrain;
    const log = this.u32[Header.terrainOffset / 4] as number;
    this.write(log, () => {
      const heights = this.reader.heights();
      for (let z = rect.z1; z <= rect.z2; z++)
        heights.fill(PIT, z * width + rect.x1, z * width + rect.x2 + 1);
      this.log(log, rect);
    });
  }

  /** Leaves the terrain log as in the middle of a write, or ends that. */
  terrainBusy(): void {
    const at = (this.u32[Header.terrainOffset / 4] as number) / 4;
    this.u32[at] = (this.u32[at] as number) ^ 1;
  }

  private grid(view: number, allyTeam: number): void {
    const part = view + (this.u32[(view + ViewStatus.gridOffset) / 4] as number);
    const { width, height } = this.reader.viewGrid();
    this.write(part, () => {
      this.u32[(part + ViewPart.allyTeam) / 4] = allyTeam;
      new Uint8Array(this.buffer, part + ViewPart.bytes, width * height).fill(0);
    });
  }

  private log(log: number, { x1, z1, x2, z2 }: TerrainRect): void {
    const written = this.u32[(log + TerrainLog.written) / 4] as number;
    const capacity = this.u32[(log + TerrainLog.capacity) / 4] as number;
    const records = log + (this.u32[(log + TerrainLog.recordsOffset) / 4] as number);
    const at = records + (written % capacity) * TerrainChange.bytes;
    this.u32[(at + TerrainChange.x1) / 4] = x1 | (z1 << 16);
    this.u32[(at + TerrainChange.x2) / 4] = x2 | (z2 << 16);
    this.u32[(log + TerrainLog.written) / 4] = written + 1;
  }

  // Under the sequence at the head of the record at byte `at`.
  private write(at: number, what: () => void): void {
    what();
    this.u32[at / 4] = (this.u32[at / 4] as number) + 2;
  }
}

/** A crater dug out of the sight of team 0, whose view is shown. */
function unseenCrater(): Game {
  const game = new Game();
  game.view(0);
  game.dig(CRATER);
  game.draw();
  return game;
}

test("a crater out of the shown team's sight waits, and is there without a team's view", () => {
  const game = unseenCrater();
  assert.notEqual(game.shown, PIT);
  game.view(NO_ALLY_TEAM);
  assert.equal(game.shown, PIT);
});

test("another team's view starts from the ground as it is", () => {
  const game = unseenCrater();
  game.view(1);
  assert.equal(game.shown, PIT);
});

test("the map's full heights are shown out of sight too", () => {
  const game = new Game();
  game.view(0);
  game.dig(game.all);
  game.draw();
  assert.equal(game.shown, PIT);
});

test("the ground as a view is shown is taken when a write kept it from being read at once", () => {
  const game = new Game();
  game.dig(CRATER);
  game.terrainBusy();
  game.view(0);
  assert.notEqual(game.shown, PIT);
  game.terrainBusy();
  game.draw();
  assert.equal(game.shown, PIT);
});
