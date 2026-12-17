// The conformance suite's dumps (tests/fixtures/conformance/*.block.gz) must be
// blocks this renderer reads: a dump left at an older interface version makes
// the suite fail before it draws anything, which only the browser run shows.
// They are published with the code, so their players must be the invented ones
// (`replay dump` --neutral-players).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { InterfaceReader } from "./interface-reader.ts";
import { Header, LAYOUT_VERSION, MAGIC } from "./layout.ts";

const DUMPS = new URL("../../../../../tests/fixtures/conformance/", import.meta.url);

function dumpNames(): string[] {
  return readdirSync(DUMPS).filter((name) => name.endsWith(".block.gz"));
}

function blockHeader(name: string): DataView {
  const bytes = gunzipSync(readFileSync(new URL(name, DUMPS)));
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

test("the suite has at least one dump", () => {
  assert.ok(dumpNames().length > 0);
});

for (const name of dumpNames()) {
  test(`${name} is a block of the renderer's interface version`, () => {
    const header = blockHeader(name);
    assert.equal(header.getUint32(Header.magic, true), MAGIC);
    assert.equal(header.getUint32(Header.version, true), LAYOUT_VERSION);
  });
}

const INVENTED = /^(Player|Spectator)\d+_*$/;

for (const name of dumpNames()) {
  test(`${name} holds only invented player names and no country or rank`, () => {
    const bytes = gunzipSync(readFileSync(new URL(name, DUMPS)));
    const reader = new InterfaceReader(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      0,
    );
    const players = (reader.readPlayers() ?? []).filter((p) => p.present);
    assert.ok(players.length > 0);
    for (const p of players) {
      assert.match(p.name, INVENTED);
      assert.ok(p.country === "" || p.country === "XX");
      assert.ok(p.rank <= 0);
    }
    const teams = reader.readTeams() ?? [];
    for (const t of teams) assert.match(t.name, /^(Gaia|Player\d+_*)$/);
  });
}
