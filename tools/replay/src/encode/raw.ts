// The recorder's raw file (engine/recorder/RecorderBlockDiff.h): a 32-byte
// header, then one record per published frame, each a list of patches (block
// offset, bytes) and of track entries (kind, key, bytes; what the engine side
// writes only on request, RecorderTracks.h). Only a recording of this
// repository's interface version is read. Read as a stream, so a whole game
// never has to be in memory.
import { LAYOUT_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";

export const RAW_MAGIC = 0x57525242; // "BRRW"
export const RAW_VERSION = 2;
const RAW_HEADER_BYTES = 32;
const FRAME_HEADER_BYTES = 16;
const PATCH_HEADER_BYTES = 8;
const TRACK_HEADER_BYTES = 12;

// Track kinds (RecorderTracks.h).
export const TrackKind = {
  viewFlags: 1,
  viewGrid: 2,
  viewRadar: 3,
  details: 4,
  defNames: 5,
} as const;

export interface RawHeader {
  rawVersion: number;
  interfaceVersion: number;
  blockBytes: number;
  /** What the block says beyond what its layout version always had (RAW_ADDITIONS in
   * engine/recorder/RecorderBlockDiff.h); 0: nothing. */
  additions: number;
}

export interface Patch {
  offset: number;
  bytes: Uint8Array; // a view into the record; copy it to keep it
}

export interface TrackEntry {
  kind: number;
  key: number;
  bytes: Uint8Array; // a view into the record
}

export interface RawFrame {
  frame: number;
  recordBytes: number;
  record: Uint8Array; // the whole record
  patches: Patch[];
  tracks: TrackEntry[];
}

const u32 = (bytes: Uint8Array, at: number) =>
  (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

export function parseHeader(bytes: Uint8Array): RawHeader {
  if (bytes.length < RAW_HEADER_BYTES || u32(bytes, 0) !== RAW_MAGIC)
    throw new Error("not a raw recording (magic)");
  const rawVersion = u32(bytes, 4);
  if (rawVersion !== RAW_VERSION) throw new Error(`raw recording version ${rawVersion}`);
  return {
    rawVersion,
    interfaceVersion: u32(bytes, 8),
    blockBytes: u32(bytes, 12),
    additions: u32(bytes, 16),
  };
}

/** Fails for a recording of another interface version than this repository's. */
export function checkInterfaceVersion(header: RawHeader): void {
  if (header.interfaceVersion !== LAYOUT_VERSION)
    throw new Error(
      `a recording of render interface ${header.interfaceVersion}; this reads ${LAYOUT_VERSION}`,
    );
}

// One frame record starting at `record` (its length is its first word).
export function parseFrame(record: Uint8Array): RawFrame {
  const count = u32(record, 8);
  const patches: Patch[] = [];
  let at = FRAME_HEADER_BYTES;
  for (let p = 0; p < count; p++) {
    const offset = u32(record, at);
    const length = u32(record, at + 4);
    patches.push({
      offset,
      bytes: record.subarray(at + PATCH_HEADER_BYTES, at + PATCH_HEADER_BYTES + length),
    });
    at += PATCH_HEADER_BYTES + length;
  }
  const tracks: TrackEntry[] = [];
  for (let t = u32(record, 12); t > 0; t--) {
    const length = u32(record, at + 8);
    const from = at + TRACK_HEADER_BYTES;
    tracks.push({
      kind: u32(record, at),
      key: u32(record, at + 4),
      bytes: record.subarray(from, from + length),
    });
    at = from + ((length + 3) & ~3);
  }
  if (at !== record.length) throw new Error(`frame record of ${record.length} bytes holds ${at}`);
  return { frame: u32(record, 4) | 0, recordBytes: record.length, record, patches, tracks };
}

// Splits a byte stream into the header and the frame records. The header is
// read whatever its interface version; frames only of this repository's.
export async function* readRaw(
  chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<RawHeader | RawFrame> {
  let buffer = new Uint8Array(1 << 20);
  let start = 0;
  let end = 0;
  let header: RawHeader | null = null;
  for await (const chunk of chunks) {
    if (end + chunk.length > buffer.length) {
      const live = end - start;
      const grown = new Uint8Array(Math.max(buffer.length, 2 * (live + chunk.length)));
      grown.set(buffer.subarray(start, end));
      buffer = grown;
      start = 0;
      end = live;
    }
    buffer.set(chunk, end);
    end += chunk.length;
    if (header === null) {
      if (end - start < RAW_HEADER_BYTES) continue;
      header = parseHeader(buffer.subarray(start, start + RAW_HEADER_BYTES));
      start += RAW_HEADER_BYTES;
      yield header;
    }
    while (end - start >= FRAME_HEADER_BYTES) {
      checkInterfaceVersion(header);
      const length = u32(buffer, start);
      if (end - start < length) break;
      // a copy: the buffer is reused for the next chunks
      yield parseFrame(buffer.slice(start, start + length));
      start += length;
    }
  }
  if (end !== start)
    throw new Error(`raw recording ends inside a frame record (${end - start} bytes)`);
}
