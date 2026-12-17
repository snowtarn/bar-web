import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  PlayerRecord,
  TableHeader,
  TeamRecord,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { neutralisePlayers, neutralName } from "./neutral-players.ts";

const FIXTURE = new URL(
  "../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

function fixture(): Uint8Array {
  return new Uint8Array(readFileSync(FIXTURE));
}

function recordAt(block: Uint8Array, headerField: number, id: number): number {
  const view = new DataView(block.buffer);
  const table = view.getUint32(headerField, true);
  const recordBytes = view.getUint32(table + TableHeader.recordBytes, true);
  return table + view.getUint32(table + TableHeader.recordsOffset, true) + id * recordBytes;
}

function text(block: Uint8Array, at: number, bytes: number): string {
  const field = block.subarray(at, at + bytes);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end >= 0 ? field.subarray(0, end) : field);
}

const playerName = (block: Uint8Array, id: number) =>
  text(block, recordAt(block, HeaderField.playersOffset, id) + PlayerRecord.name, 32);
const teamName = (block: Uint8Array, id: number) =>
  text(block, recordAt(block, HeaderField.teamsOffset, id) + TeamRecord.name, 32);

test("a neutral name is padded to the original's length when that is longer", () => {
  assert.equal(neutralName(3, false, 12), "Player3_____");
  assert.equal(neutralName(3, false, 2), "Player3");
  assert.equal(neutralName(1, true, 0), "Spectator1");
});

test("players get invented names, a neutral country and rank 0", () => {
  const block = fixture();
  neutralisePlayers(block);
  assert.equal(playerName(block, 0), "Player0___"); // "red player" is ten bytes
  assert.equal(playerName(block, 1), "Spectator1");
  const at = recordAt(block, HeaderField.playersOffset, 0);
  assert.equal(text(block, at + PlayerRecord.country, 4), "XX");
  assert.equal(new DataView(block.buffer).getInt32(at + PlayerRecord.rank, true), 0);
});

test("a team named after a player is named as the player is now", () => {
  const block = fixture();
  const before = teamName(block, 0);
  assert.equal(before, playerName(block, 0));
  neutralisePlayers(block);
  assert.equal(teamName(block, 0), playerName(block, 0));
});

test("a team named after no player keeps its name", () => {
  const block = fixture();
  const at = recordAt(block, HeaderField.teamsOffset, 1) + TeamRecord.name;
  block.set(new TextEncoder().encode("Gaia\0"), at);
  neutralisePlayers(block);
  assert.equal(teamName(block, 1), "Gaia");
});
