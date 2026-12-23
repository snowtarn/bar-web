import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { tempDir } from "../common/testing.ts";
import { contentWithLogger, loggerFiles } from "./logger.ts";

const LUAUI = `ab${"1".repeat(30)}`;
const OTHER = `ab${"2".repeat(30)}`;
const SIZE = 400;

// One file of an unpacked .sdp (pages/player/data/rapid.mjs, parseSdp).
function sdpFile(name: string, md5: string): Buffer {
  const numbers = Buffer.alloc(8);
  numbers.writeUInt32BE(SIZE, 4);
  return Buffer.concat([
    Buffer.from([name.length]),
    Buffer.from(name),
    Buffer.from(md5, "hex"),
    numbers,
  ]);
}

const poolFile = (dir: string, md5: string) => join(dir, "pool", "ab", `${md5.slice(2)}.gz`);

function content(): string {
  const dir = tempDir();
  for (const folder of ["rapid/repos/byar", "packages", "maps", "pool/ab"])
    mkdirSync(join(dir, folder), { recursive: true });
  writeFileSync(join(dir, "rapid/repos/byar/versions.gz"), gzipSync("t,abc123,,Game 1\n"));
  writeFileSync(
    join(dir, "packages/abc123.sdp"),
    gzipSync(Buffer.concat([sdpFile("LuaUI.lua", LUAUI), sdpFile("other.lua", OTHER)])),
  );
  writeFileSync(poolFile(dir, LUAUI), gzipSync("the game's LuaUI"));
  writeFileSync(poolFile(dir, OTHER), gzipSync("another file"));
  return dir;
}

const unpacked = (file: string) => gunzipSync(readFileSync(file)).toString("utf8");

test("the run's content has the game's luaui.lua replaced, at its size, and the rest as it is", () => {
  const from = content();
  const out = join(tempDir(), "content");
  contentWithLogger(from, out, "Game 1");
  const entry = unpacked(poolFile(out, LUAUI));
  assert.match(entry, /VFS\.Include/);
  assert.equal(entry.length, SIZE);
  assert.equal(unpacked(poolFile(out, OTHER)), "another file");
  assert.equal(unpacked(poolFile(from, LUAUI)), "the game's LuaUI");
});

test("the logger plays at the asked speed, the replay's own maximum raised to it", () => {
  const config = loggerFiles(1000)["LuaUI/Config/replay_config.lua"] as string;
  assert.match(config, /speed = 1000,/);
  assert.match(config, /setmaxspeed 1000/);
});
