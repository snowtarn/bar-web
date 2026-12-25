// The engine's file system, set up before main(): game files on read-only WORKERFS mounts
// (never copied into wasm memory), the write directory in MEMFS. Same layout as
// tools/replay/src/record/run-engine.ts with scripts/wasm-headless.sh's arguments.

import { CACHE_PATH } from "./archive-cache.mjs";

const dirname = (path) => path.slice(0, path.lastIndexOf("/"));

export const WRITE_DIR = "/write";
const CONFIG_DIR = `${WRITE_DIR}/LuaUI/Config`;
const WIDGET_DIR = `${WRITE_DIR}/LuaUI/Widgets`;
export const CHECKSUMS = `${CONFIG_DIR}/checksums.txt`;
export const TIMING = `${CONFIG_DIR}/timing.csv`;
export const STATS = `${CONFIG_DIR}/stats.csv`;
export const PROFILE = `${CONFIG_DIR}/profile.csv`;

export function startScript(demoFile) {
  return `[GAME]\n{\n\tDemoFile=${demoFile};\n\tHostIP=127.0.0.1;\n\tHostPort=28452;\n\tIsHost=1;\n\tMyPlayerName=viewer;\n}\n`;
}

// Saves 1.8 GB of linear memory together; changes neither checksums nor speed.
export const REDUCED_SETTINGS = Object.freeze({
  UseLuaMemPools: "0",
  TextureMemPoolSize: "0",
  VFSCacheArchiveFiles: "0",
});

export function runSettings(defaults = {}, manifestSettings = {}) {
  return { ...defaults, ...manifestSettings };
}

export function springSettings(settings) {
  return Object.entries(settings)
    .map(([key, value]) => `${key} = ${value}\n`)
    .join("");
}

export function replayConfig(speed, stopFrame) {
  if (stopFrame === undefined) return `return { speed = ${speed} }\n`;
  return `return { speed = ${speed}, commands = { { frame = ${stopFrame}, cmd = "quitforce" } } }\n`;
}

// A stored package's script is served by the site but its wasm by the data host.
export function wasmLocator(wasmUrl) {
  if (!wasmUrl) return {};
  return { locateFile: (path, prefix) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) };
}

// A network client (spectate/worker/network-client.mjs) runs without --only-local.
export function engineArguments(dataDir, { onlyLocal = true } = {}) {
  return [
    "--isolation-dir",
    dataDir,
    ...(onlyLocal ? ["--only-local"] : []),
    "--isolation",
    "--write-dir",
    WRITE_DIR,
    `${WRITE_DIR}/startscript.txt`,
  ];
}

export function mountReadOnly(module, mountpoint, blobs) {
  module.FS.mkdirTree(mountpoint);
  module.FS.mount(module.WORKERFS, { blobs }, mountpoint);
}

export function writeRunFiles(
  module,
  {
    links,
    widget,
    speed,
    stopFrame,
    settings,
    demoFile,
    script,
    archiveCache,
    luaUIHandler,
    luaUIFiles = [],
  },
) {
  const { FS } = module;
  FS.mkdirTree(WIDGET_DIR);
  for (const [name, target] of Object.entries(links)) FS.symlink(target, `${WRITE_DIR}/${name}`);
  FS.mkdirTree(CONFIG_DIR);
  FS.writeFile(`${WIDGET_DIR}/sync_logger.lua`, widget);
  if (luaUIHandler) FS.writeFile(`${WRITE_DIR}/${luaUIHandler.path}`, luaUIHandler.text);
  for (const { path, text } of luaUIFiles) {
    FS.mkdirTree(dirname(`${WRITE_DIR}/${path}`));
    FS.writeFile(`${WRITE_DIR}/${path}`, text);
  }
  FS.writeFile(`${CONFIG_DIR}/replay_config.lua`, replayConfig(speed, stopFrame));
  FS.writeFile(`${WRITE_DIR}/springsettings.cfg`, springSettings(settings));
  FS.writeFile(`${WRITE_DIR}/startscript.txt`, script ?? startScript(demoFile));
  if (archiveCache) {
    FS.mkdirTree(dirname(CACHE_PATH));
    FS.writeFile(CACHE_PATH, archiveCache);
  }
}

// The engine accepts a cached archive only if its file has the cached mtime, and WORKERFS
// gives a mounted file the time of the mount.
export function stampArchives(module, seconds, paths) {
  for (const path of paths) module.FS.utime(path, seconds * 1000, seconds * 1000);
}

// A read of a file at `position` as a read of its pack (place: {id, pack, offset}).
export function packRead(place, size, position, length) {
  return {
    key: `pack:${place.id}`,
    position: place.offset + position,
    length: Math.max(0, Math.min(length, size - position)),
  };
}

// Files kept in packs (placeOf: pack-store.mjs packPlace) share their pack's blocks, so one
// read also fetches the neighbours.
export function cacheReads(module, cache, placeOf = () => null) {
  const { WORKERFS } = module;
  const fetcher = (blob) => (start, end) =>
    new Uint8Array(WORKERFS.reader.readAsArrayBuffer(blob.slice(start, end)));
  WORKERFS.stream_ops.read = (stream, buffer, offset, length, position) => {
    const node = stream.node;
    const place = placeOf(node.contents);
    if (!place) {
      return cache.read(
        node.id,
        node.size,
        fetcher(node.contents),
        buffer,
        offset,
        length,
        position,
      );
    }
    const at = packRead(place, node.size, position, length);
    return cache.read(
      at.key,
      place.pack.size,
      fetcher(place.pack),
      buffer,
      offset,
      at.length,
      at.position,
    );
  };
}

const TELL_BYTES = 50e6;

// All read-only mounts share WORKERFS's stream ops. `tell` hears the bytes read so far about every
// TELL_BYTES: a sign of life while the engine reads without a word.
export function countReads(module, tell = () => {}) {
  const counts = { files: new Set(), bytes: 0, calls: 0, ms: 0 };
  let told = 0;
  const ops = module.WORKERFS.stream_ops;
  const read = ops.read;
  ops.read = (stream, ...rest) => {
    const started = performance.now();
    const n = read(stream, ...rest);
    counts.ms += performance.now() - started;
    counts.calls++;
    counts.files.add(stream.node);
    counts.bytes += n;
    if (counts.bytes - told >= TELL_BYTES) {
      told = counts.bytes;
      tell(told);
    }
    return n;
  };
  return () => ({
    files: counts.files.size,
    bytes: counts.bytes,
    calls: counts.calls,
    seconds: counts.ms / 1000,
  });
}

// Measures which game files a replay needs (read-trace.mjs).
export function traceReads(module, trace) {
  const ops = module.WORKERFS.stream_ops;
  const read = ops.read;
  ops.read = (stream, ...rest) => {
    const n = read(stream, ...rest);
    trace.read(stream.node, n, performance.now());
    return n;
  };
  return () =>
    trace.rows(
      (node) => module.FS.getPath(node),
      (node) => node.size,
    );
}

export function readText(module, path) {
  try {
    return module.FS.readFile(path, { encoding: "utf8" });
  } catch {
    return "";
  }
}

export function readFrom(module, path, from) {
  const { FS } = module;
  let stream;
  try {
    stream = FS.open(path, "r");
    const size = FS.stat(path).size;
    const buffer = new Uint8Array(Math.max(0, size - from));
    FS.read(stream, buffer, 0, buffer.length, from);
    return { text: new TextDecoder().decode(buffer), size };
  } catch {
    return { text: "", size: from };
  } finally {
    if (stream) FS.close(stream);
  }
}

// Reads only the tail of the checksum log.
export function lastLoggedFrame(module, tailBytes = 256) {
  const { FS } = module;
  let stream;
  try {
    stream = FS.open(CHECKSUMS, "r");
    const size = FS.stat(CHECKSUMS).size;
    const length = Math.min(size, tailBytes);
    const buffer = new Uint8Array(length);
    FS.read(stream, buffer, 0, length, size - length);
    return lastFrameOf(new TextDecoder().decode(buffer));
  } catch {
    return null;
  } finally {
    if (stream) FS.close(stream);
  }
}

export function lastFrameOf(tail) {
  const lines = tail.split("\n").slice(0, -1); // the part after the last newline is incomplete
  const last = lines[lines.length - 1]?.trim().split(/\s+/)[0];
  return last ? Number(last) : null;
}
