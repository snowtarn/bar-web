// Sorts the files an engine run read (read-trace.mjs rows) by what they are, using
// the game package's own file names: which of the game's files the simulation needs,
// which ones only the engine's checksum of the whole archive reads, and which are
// never read. Pure functions; read-report-cli.mjs reads the files and prints.

const KIND_BY_EXTENSION = {
  s3o: "models",
  "3do": "models",
  dds: "images",
  png: "images",
  tga: "images",
  jpg: "images",
  bmp: "images",
  ico: "images",
  wav: "sounds",
  ogg: "sounds",
  mp3: "sounds",
};
const DEFINITION_DIRS = ["units/", "weapons/", "features/", "gamedata/", "unitpics/", "armor"];

export const KINDS = ["lua", "definitions", "models", "images", "sounds", "other"];

// The kind of a file of the game by its name in the package ("objects3d/arm/a.s3o").
export function kindOf(name) {
  const lower = name.toLowerCase();
  const extension = lower.slice(lower.lastIndexOf(".") + 1);
  if (KIND_BY_EXTENSION[extension]) return KIND_BY_EXTENSION[extension];
  if (extension === "lua")
    return DEFINITION_DIRS.some((d) => lower.startsWith(d)) ? "definitions" : "lua";
  return "other";
}

// The md5 a pool path names ("/content/pool/ab/cdef....gz" -> "abcdef..."), or null.
export function poolMd5(path) {
  const match = /\/pool\/([0-9a-f]{2})\/([0-9a-f]{30})\.gz$/.exec(path);
  return match ? match[1] + match[2] : null;
}

// What a traced path is: {group: "game"|"map"|"engine"|"index"|"replay", kind?, name?}.
export function classify(path, nameOfMd5) {
  const md5 = poolMd5(path);
  if (md5) {
    const name = nameOfMd5.get(md5) ?? "(not in the package)";
    return { group: "game", kind: kindOf(name), name };
  }
  if (path.startsWith("/content/maps/")) return { group: "map" };
  if (path.startsWith("/content/demos/") || path.startsWith("/demo/")) return { group: "replay" };
  if (path.startsWith("/content/")) return { group: "index" };
  return { group: "engine" };
}

const STRETCHES = ["boot", "archive", "load", "play"];

function emptyCell() {
  return { files: 0, size: 0, bytesRead: 0 };
}

function add(cell, row) {
  cell.files++;
  cell.size += row.size;
  cell.bytesRead += row.bytes;
}

// What the simulation needs of a file: it reads it outside the archive check.
export const needsSimulation = (row) =>
  STRETCHES.some((s) => s !== "archive" && row.bytesIn[s] > 0);

// {byGroup, byKind}: for each kind of game file (and each other group), the files the
// run read only for the archive check, the files it needs for the simulation, and the
// bytes read in each stretch. `size` is the stored (gzipped) file's size, what a
// download of the file costs.
export function summarize(rows, nameOfMd5) {
  const result = { groups: {}, kinds: {} };
  for (const row of rows) {
    const what = classify(row.path, nameOfMd5);
    const [section, name] =
      what.group === "game" ? [result.kinds, what.kind] : [result.groups, what.group];
    section[name] ??= {};
    const table = section[name];
    const key = needsSimulation(row) ? "needed" : "checksumOnly";
    table[key] ??= emptyCell();
    add(table[key], row);
    for (const s of STRETCHES)
      table[`read_${s}`] = (table[`read_${s}`] ?? 0) + (row.bytesIn[s] ?? 0);
  }
  return result;
}

// The package's files that no row read: {files, size} given each file's stored size.
export function neverRead(sdpFiles, rows, storedSize) {
  const read = new Set(rows.map((r) => poolMd5(r.path)));
  const seen = new Set();
  const total = { files: 0, size: 0 };
  for (const { md5 } of sdpFiles) {
    if (read.has(md5) || seen.has(md5)) continue;
    seen.add(md5);
    total.files++;
    total.size += storedSize(md5);
  }
  return total;
}

// Files a viewer run needed beyond the plain run: read outside the archive check by the
// viewer run, and not by the plain run (what drawing asks of the engine's file system).
export function onlyIn(viewerRows, baseRows) {
  const base = new Map(baseRows.map((r) => [r.path, r]));
  return viewerRows.filter(
    (r) => needsSimulation(r) && !(base.has(r.path) && needsSimulation(base.get(r.path))),
  );
}

export function nameIndex(sdpFiles) {
  return new Map(sdpFiles.map(({ md5, name }) => [md5, name]));
}
