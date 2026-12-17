import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzip } from "../data/gzip.mjs";
import { poolPath } from "../data/rapid.mjs";
import { HANDLER, HANDLER_PATH, luaUIIsOff, stubOfSize, withLuaUIStub } from "./luaui-stub.mjs";

const MD5 = "0123456789abcdef0123456789abcdef";
const OTHER = "fedcba9876543210fedcba9876543210";
const original = { name: poolPath(MD5), data: new Blob(["original"]) };
const other = { name: poolPath(OTHER), data: new Blob(["other"]) };
const sdp = (name, size = 1851) => [
  { name, md5: MD5, size },
  { name: "luaui/main.lua", md5: OTHER, size: 10 },
];

const textOf = async (blob) => new TextDecoder().decode(await gunzip(blob));

test("LuaUI is off when the setting says 0", () => {
  assert.equal(luaUIIsOff({ RenderInterfaceLuaUI: "0" }), true);
  assert.equal(luaUIIsOff({ RenderInterfaceLuaUI: "1" }), false);
  assert.equal(luaUIIsOff({}), false);
});

test("the stub has the size of the file it replaces, or none when that is too small", () => {
  assert.equal(stubOfSize(1851).length, 1851);
  assert.equal(stubOfSize(5), null);
});

test("the game's luaui.lua is replaced by the stub, the other files stay", async () => {
  const blobs = await withLuaUIStub([original, other], sdp("luaui.lua"));
  assert.equal(blobs[1], other);
  const stub = await textOf(blobs[0].data);
  assert.equal(stub.length, 1851);
  assert.match(stub, /^-- bar-web viewer: the game's widgets are not loaded/);
});

test("the name is matched without regard to case", async () => {
  const blobs = await withLuaUIStub([original], sdp("LuaUI.lua"));
  assert.notEqual(blobs[0], original);
});

test("nothing changes without a luaui.lua, or when it is not among the files", async () => {
  const blobs = [original];
  assert.equal(await withLuaUIStub(blobs, sdp("other.lua")), blobs);
  assert.equal(await withLuaUIStub([other], sdp("luaui.lua")).then((b) => b[0]), other);
  assert.equal(await withLuaUIStub(blobs, sdp("luaui.lua", 3)), blobs);
});

test("the stub includes the handler from the write directory", async () => {
  const [{ data }] = await withLuaUIStub([original], sdp("luaui.lua"));
  assert.ok((await textOf(data)).includes(`VFS.Include("${HANDLER_PATH}", nil, VFS.RAW)`));
});

test("the handler loads only the logger widget and hands it its call-ins", () => {
  assert.match(HANDLER, /"LuaUI\/Widgets\/sync_logger\.lua"/);
  for (const callIn of ["Shutdown", "GameOver", "GameFrame", "UnitDamaged", "Update"])
    assert.ok(HANDLER.includes(`"${callIn}"`), callIn);
  assert.match(HANDLER, /logger:Initialize\(\)/);
});

test("the handler loads no widget when LuaUI is turned off after the game has loaded", () => {
  assert.match(HANDLER, /GetConfigInt\("RenderInterfaceLuaUI", 1\) ~= 0/);
});

test("the handler quits 12 seconds after the game is over, as BAR's Autoquit widget does", () => {
  assert.match(HANDLER, /QUIT_DELAY = 12/);
  assert.match(HANDLER, /SendCommands\("quitforce"\)/);
});
