// Checks of a stored file against what is known about it, before it counts as downloaded.

import { createMd5 } from "./md5.mjs";

// The MD5 of the content of a gzip stream (the pool names a file by it).
export async function gzipMd5(stream) {
  const hash = createMd5();
  const reader = stream.pipeThrough(new DecompressionStream("gzip")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return hash.digest();
    hash.update(value);
  }
}

const TRAILER = 8;

async function gzipTrailer(file) {
  const view = new DataView(await file.slice(file.size - TRAILER).arrayBuffer());
  return { crc32: view.getUint32(0, true), size: view.getUint32(4, true) };
}

async function trailerProblem(file, entry) {
  if (file.size < TRAILER) return `too short for a gzip file (${file.size} bytes)`;
  const trailer = await gzipTrailer(file);
  if (entry.unpackedSize !== undefined && trailer.size !== entry.unpackedSize % 2 ** 32)
    return `its content has ${trailer.size} bytes, the package says ${entry.unpackedSize}`;
  if (entry.crc32 !== undefined && trailer.crc32 !== entry.crc32)
    return `its content's CRC-32 is ${trailer.crc32.toString(16)}, the package says ${entry.crc32.toString(16)}`;
  return null;
}

// null when `file` is what the entry says, else a sentence saying what is wrong.
// A pool file's end is checked against the package's CRC-32 and size (finds a cut-short file
// or another file under the name); `full` also inflates it and compares the MD5 with the
// name, which reads the whole file and costs time.
export async function problemWith(file, entry, written, { full = false } = {}) {
  if (file.size !== written) return `stored ${file.size} bytes but wrote ${written}`;
  if (entry.size !== undefined && file.size !== entry.size)
    return `got ${file.size} bytes, expected ${entry.size}`;
  if (file.size === 0) return "the file is empty";
  if (entry.md5 === undefined) return null;
  const trailer = await trailerProblem(file, entry);
  if (trailer || !full) return trailer;
  const actual = await gzipMd5(file.stream()).catch((error) => `unreadable (${error.message})`);
  return actual === entry.md5 ? null : `content hash ${actual}, expected ${entry.md5}`;
}

const hex = (buffer) =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

// What is wrong with a downloaded bundle (data/bundles.mjs, named by its SHA-256), or null.
export async function bundleProblem(bytes, sha256) {
  const actual = hex(await crypto.subtle.digest("SHA-256", bytes));
  return actual === sha256 ? null : `content hash ${actual}, expected ${sha256}`;
}
