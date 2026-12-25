import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countReads,
  engineArguments,
  lastFrameOf,
  packRead,
  REDUCED_SETTINGS,
  readFrom,
  replayConfig,
  runSettings,
  springSettings,
  startScript,
  wasmLocator,
  writeRunFiles,
} from "./engine-fs.mjs";

test("the start script plays the demo file as host", () => {
  const script = startScript("/demo/x y.sdfz");
  assert.match(script, /DemoFile=\/demo\/x y\.sdfz;/);
  assert.match(script, /IsHost=1;/);
});

test("settings are written one per line", () => {
  assert.equal(
    springSettings({ UseLuaMemPools: 0, VFSCacheArchiveFiles: 0 }),
    "UseLuaMemPools = 0\nVFSCacheArchiveFiles = 0\n",
  );
});

test("a run's settings are the page's defaults, overridden key by key by the manifest's", () => {
  assert.deepEqual(runSettings(REDUCED_SETTINGS, { UseLuaMemPools: "1", X: "2" }), {
    UseLuaMemPools: "1",
    TextureMemPoolSize: "0",
    VFSCacheArchiveFiles: "0",
    X: "2",
  });
  assert.deepEqual(runSettings(undefined, undefined), {});
});

test("the reduced settings turn off the memory pools and the archive cache", () => {
  assert.equal(
    springSettings(REDUCED_SETTINGS),
    "UseLuaMemPools = 0\nTextureMemPoolSize = 0\nVFSCacheArchiveFiles = 0\n",
  );
});

test("the widget config sets the speed", () => {
  assert.equal(replayConfig(50), "return { speed = 50 }\n");
});

test("a run of the first frames ends the engine at the frame asked for", () => {
  assert.equal(
    replayConfig(0, 3000),
    'return { speed = 0, commands = { { frame = 3000, cmd = "quitforce" } } }\n',
  );
});

test("the engine runs isolated, local only, on the start script", () => {
  assert.deepEqual(engineArguments("/engine"), [
    "--isolation-dir",
    "/engine",
    "--only-local",
    "--isolation",
    "--write-dir",
    "/write",
    "/write/startscript.txt",
  ]);
});

test("the last frame comes from the last complete line", () => {
  assert.equal(lastFrameOf("1 0000000a\n2 0000000b\n3 00"), 2);
  assert.equal(lastFrameOf("1 0000000a\n2 0000000b\n"), 2);
  assert.equal(lastFrameOf("1 00"), null);
});

test("a manifest's own wasm address replaces the one beside the script, and only that", () => {
  const { locateFile } = wasmLocator("https://data.example/e/spring-headless.wasm.br");
  assert.equal(
    locateFile("spring-headless.wasm", "https://site.example/e/"),
    "https://data.example/e/spring-headless.wasm.br",
  );
  assert.equal(
    locateFile("other.data", "https://site.example/e/"),
    "https://site.example/e/other.data",
  );
  assert.deepEqual(wasmLocator(undefined), {});
});

// A module whose FS keeps what writeRunFiles writes.
function fakeModule() {
  const files = {};
  const FS = { mkdirTree() {}, symlink() {}, writeFile: (path, data) => (files[path] = data) };
  return { files, module: { FS } };
}

const run = { links: {}, widget: "W", speed: 0, settings: {}, demoFile: "d" };

test("the LuaUI stub's handler is written to the write directory when the run has the stub", () => {
  const stubbed = fakeModule();
  writeRunFiles(stubbed.module, {
    ...run,
    luaUIHandler: { path: "LuaUI/viewer_main.lua", text: "sync_logger.lua" },
  });
  assert.match(stubbed.files["/write/LuaUI/viewer_main.lua"], /sync_logger\.lua/);
  const plain = fakeModule();
  writeRunFiles(plain.module, run);
  assert.equal(plain.files["/write/LuaUI/viewer_main.lua"], undefined);
});

test("our LuaUI files are written to the write directory, in their folders", () => {
  const { files, module } = fakeModule();
  writeRunFiles(module, {
    ...run,
    luaUIFiles: [
      { path: "LuaUI/Widgets/ours.lua", text: "ours" },
      { path: "LuaUI/barweb/bridge.lua", text: "bridge" },
    ],
  });
  assert.equal(files["/write/LuaUI/Widgets/ours.lua"], "ours");
  assert.equal(files["/write/LuaUI/barweb/bridge.lua"], "bridge");
});

// A module whose FS holds one file with `text`, read as Emscripten's FS reads.
function moduleWith(path, text) {
  const bytes = new TextEncoder().encode(text);
  const FS = {
    open(p) {
      if (p !== path) throw new Error("ENOENT");
      return {};
    },
    stat: () => ({ size: bytes.length }),
    read: (_stream, buffer, offset, length, position) =>
      buffer.set(bytes.subarray(position, position + length), offset),
    close() {},
  };
  return { FS };
}

test("a file is read from a byte on, with its size to read on from next time", () => {
  const module = moduleWith("/c.txt", "30 aa\n60 bb\n");
  assert.deepEqual(readFrom(module, "/c.txt", 6), { text: "60 bb\n", size: 12 });
  assert.deepEqual(readFrom(module, "/c.txt", 12), { text: "", size: 12 });
});

test("a file not written yet reads as nothing", () => {
  assert.deepEqual(readFrom(moduleWith("/c.txt", ""), "/other.txt", 0), { text: "", size: 0 });
});

test("a read of a packed file is a read of its pack, at the file's offset", () => {
  const place = { id: "p1", pack: null, offset: 100 };
  assert.deepEqual(packRead(place, 10, 4, 3), { key: "pack:p1", position: 104, length: 3 });
});

test("a read of a packed file stops at the file's end", () => {
  const place = { id: "p1", pack: null, offset: 100 };
  assert.deepEqual(packRead(place, 10, 8, 5).length, 2);
  assert.deepEqual(packRead(place, 10, 12, 5).length, 0);
});

test("reads are counted, and told about every 50 MB", () => {
  const module = { WORKERFS: { stream_ops: { read: () => 20e6 } } };
  const told = [];
  const counts = countReads(module, (bytes) => told.push(bytes));
  for (let i = 0; i < 6; i++) module.WORKERFS.stream_ops.read({ node: "a file" });
  assert.deepEqual(told, [60e6, 120e6]);
  assert.equal(counts().bytes, 120e6);
});
