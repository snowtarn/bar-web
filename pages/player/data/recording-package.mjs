// A recording as one file, the same bytes for the same game on every computer: what a recording
// made elsewhere is handed on as, and what two recordings of a game are compared by (its SHA-256).
//   BARREC1\n
//   [["checksums.txt",612345],["chunks/000000.bin.br",81234],...]\n    JSON, sorted by path
//   the files' bytes in that order
// The files are the encoder's (tools/replay/src/encode/format7/recording-writer.ts), unchanged,
// and checksums.txt: the engine's sync checksum of each frame up to the recording's last. What an
// engine still writes after that depends on how fast the computer is.

export const MAGIC = "BARREC1\n";
export const CHECKSUMS = "checksums.txt";
export const MAX_HEAD_BYTES = 1 << 20;

const sizeOf = (body) => body.size ?? body.length;
const byPath = ([a], [b]) => (a < b ? -1 : 1);

// The package of `files` (path to a Blob or its bytes) as parts to join, such as a Blob's.
export function packageParts(files) {
  const sorted = [...files].sort(byPath);
  const list = JSON.stringify(sorted.map(([path, body]) => [path, sizeOf(body)]));
  return [new TextEncoder().encode(`${MAGIC}${list}\n`), ...sorted.map(([, body]) => body)];
}

const isSize = (value) => Number.isSafeInteger(value) && value >= 0;
const isEntry = (entry) =>
  Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && isSize(entry[1]);
const isSorted = (list) => list.every(([path], i) => i === 0 || list[i - 1][0] < path);

// The files of the package that begins with `bytes`: [{path, at, size}, ...]. Throws for none.
// The paths are only what the package says: whoever writes them to a disk checks them.
export function readHead(bytes) {
  const end = bytes.indexOf(10, MAGIC.length);
  const text = new TextDecoder().decode(bytes.subarray(0, Math.max(end, 0)));
  if (!text.startsWith(MAGIC)) throw new Error("not a recording's package");
  const list = JSON.parse(text.slice(MAGIC.length));
  if (!Array.isArray(list) || !list.every(isEntry) || !isSorted(list))
    throw new Error("the package's list of files cannot be read");
  let at = end + 1;
  return list.map(([path, size]) => {
    const file = { path, at, size };
    at += size;
    return file;
  });
}

// The engine's checksum file up to and including `lastFrame`: a line "<frame> <hex>" each.
export function checksumsUpTo(text, lastFrame) {
  const lines = text
    .split("\n")
    .filter((line) => line !== "" && Number(line.split(" ")[0]) <= lastFrame);
  return lines.map((line) => `${line}\n`).join("");
}
