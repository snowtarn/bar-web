// Rewrites a zip archive's files (BAR's .sdz is one) without touching the others: a file the
// rewrite leaves alone is copied as it is stored, a replaced one is stored deflated. The
// result is the same for the same input (fixed times, entries in the archive's order).
import { crc32, deflateRawSync } from "node:zlib";

const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const CENTRAL_SIZE = 46;
const LOCAL_SIZE = 30;
const DEFLATED = 8;
const VERSION = 20;
const FIXED_TIME = 0;
const FIXED_DATE = (1 << 5) | 1; // 1980-01-01

export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  size: number; // unpacked
  stored: Buffer; // as the archive holds it
}

function endOfArchive(zip: Buffer): number {
  for (let at = zip.length - END_SIZE; at >= 0; at--)
    if (zip.readUInt32LE(at) === END_SIGNATURE) return at;
  throw new Error("not a zip archive: no end record");
}

function entryAt(zip: Buffer, central: number): { entry: ZipEntry; next: number } {
  if (zip.readUInt32LE(central) !== CENTRAL_SIGNATURE) throw new Error("broken zip directory");
  const method = zip.readUInt16LE(central + 10);
  const crc = zip.readUInt32LE(central + 16);
  const storedSize = zip.readUInt32LE(central + 20);
  const size = zip.readUInt32LE(central + 24);
  const nameLength = zip.readUInt16LE(central + 28);
  const extraLength = zip.readUInt16LE(central + 30);
  const commentLength = zip.readUInt16LE(central + 32);
  const local = zip.readUInt32LE(central + 42);
  const name = zip.toString("utf8", central + CENTRAL_SIZE, central + CENTRAL_SIZE + nameLength);
  if (zip.readUInt32LE(local) !== LOCAL_SIGNATURE) throw new Error(`broken zip entry ${name}`);
  const data = local + LOCAL_SIZE + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  return {
    entry: { name, method, crc, size, stored: zip.subarray(data, data + storedSize) },
    next: central + CENTRAL_SIZE + nameLength + extraLength + commentLength,
  };
}

export function readZip(zip: Buffer): ZipEntry[] {
  const end = endOfArchive(zip);
  const count = zip.readUInt16LE(end + 10);
  const entries: ZipEntry[] = [];
  let central = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const { entry, next } = entryAt(zip, central);
    entries.push(entry);
    central = next;
  }
  return entries;
}

// The entry holding `bytes`, deflated.
export function deflatedEntry(name: string, bytes: Uint8Array): ZipEntry {
  return {
    name,
    method: DEFLATED,
    crc: crc32(bytes),
    size: bytes.length,
    stored: deflateRawSync(bytes, { level: 9 }),
  };
}

function header(signature: number, size: number, entry: ZipEntry, name: Buffer): Buffer {
  const out = Buffer.alloc(size + name.length);
  const at = signature === LOCAL_SIGNATURE ? 4 : 6; // the central header has two more version fields
  out.writeUInt32LE(signature, 0);
  out.writeUInt16LE(VERSION, 4);
  if (at === 6) out.writeUInt16LE(VERSION, 6);
  out.writeUInt16LE(0x0800, at + 2); // names are UTF-8
  out.writeUInt16LE(entry.method, at + 4);
  out.writeUInt16LE(FIXED_TIME, at + 6);
  out.writeUInt16LE(FIXED_DATE, at + 8);
  out.writeUInt32LE(entry.crc, at + 10);
  out.writeUInt32LE(entry.stored.length, at + 14);
  out.writeUInt32LE(entry.size, at + 18);
  out.writeUInt16LE(name.length, at + 22);
  name.copy(out, size);
  return out;
}

export function writeZip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const local = Buffer.concat([header(LOCAL_SIGNATURE, LOCAL_SIZE, entry, name), entry.stored]);
    const central = header(CENTRAL_SIGNATURE, CENTRAL_SIZE, entry, name);
    central.writeUInt32LE(offset, 42);
    parts.push(local);
    directory.push(central);
    offset += local.length;
  }
  const listing = Buffer.concat(directory);
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(listing.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, listing, end]);
}
