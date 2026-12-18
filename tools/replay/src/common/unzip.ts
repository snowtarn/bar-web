// A zip archive's files, read in Node alone: the central directory's entries, stored or
// deflated (what zip and Windows' own "compressed folder" write). Not zip64 or encrypted ones.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { inflateRawSync } from "node:zlib";
import { inside } from "./untar.ts";

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

export interface ZipEntry {
  path: string;
  data: Uint8Array; // empty for a folder
}

function endRecord(view: DataView): number {
  for (let at = view.byteLength - 22; at >= 0; at--)
    if (view.getUint32(at, true) === END_SIGNATURE) return at;
  throw new Error("not a zip archive: no end of central directory");
}

function entryData(
  archive: Uint8Array,
  view: DataView,
  local: number,
  method: number,
  size: number,
) {
  if (view.getUint32(local, true) !== LOCAL_SIGNATURE) throw new Error("a broken zip entry");
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const bytes = archive.subarray(start, start + size);
  if (method === STORED) return bytes;
  if (method === DEFLATED) return new Uint8Array(inflateRawSync(bytes));
  throw new Error(`a zip entry compressed with method ${method} is not taken`);
}

/** The archive's entries, in the central directory's order. */
export function zipEntries(archive: Uint8Array): ZipEntry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const end = endRecord(view);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== ENTRY_SIGNATURE) throw new Error("a broken zip directory");
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const path = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    const folder = path.endsWith("/");
    entries.push({
      path,
      data: folder ? new Uint8Array() : entryData(archive, view, local, method, size),
    });
    at += 46 + nameLength + extra;
  }
  return entries;
}

/** Writes the archive's entries under `root`. */
export function unzip(archive: Uint8Array, root: string): void {
  for (const entry of zipEntries(archive)) {
    const target = inside(root, entry.path);
    if (entry.path.endsWith("/")) mkdirSync(target, { recursive: true });
    else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, entry.data);
    }
  }
}
