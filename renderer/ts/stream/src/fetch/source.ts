// Where a recording's files come from: the storage (FetchSource), a directory
// (tools), memory (tests). Each answer is the file's bytes as decoded (a
// browser undoes the Content-Encoding itself).
import type { Manifest } from "../format/manifest.ts";
import type { PlaybackBuffer } from "./playback-buffer.ts";

// What a source says of its requests, for the page's debug log.
export interface FetchReport {
  requests: number;
  failed: number;
  inFlight: number; // requests started and not answered yet
  inFlightMs: number; // the oldest one's age
  lastName: string | null; // the last request answered, its time to the answer and its size
  lastMs: number | null;
  lastBytes: number | null;
  lastError: string | null;
}

export interface Source {
  manifest(): Promise<Manifest>;
  // A whole file (the header, a chunk's track files).
  file(name: string): Promise<Uint8Array>;
  // A file's bytes as they arrive, read only as fast as they are taken (a chunk).
  // A piece is valid until the next is asked for (the reader may fill its buffer again).
  stream(name: string): AsyncIterator<Uint8Array>;
  report?(): FetchReport;
  // The playback buffer that decides what is fetched when, if the source has one.
  readonly buffer?: PlaybackBuffer | null;
}

// A source over files held in memory (tests).
export class MemorySource implements Source {
  readonly files: Map<string, Uint8Array>;
  private readonly manifestValue: Manifest;
  private readonly pieceBytes: number;

  // pieceBytes: a streamed file is handed out in pieces of this size.
  constructor(manifest: Manifest, files: Map<string, Uint8Array>, pieceBytes = 1 << 16) {
    this.manifestValue = manifest;
    this.files = files;
    this.pieceBytes = pieceBytes;
  }

  async manifest(): Promise<Manifest> {
    return this.manifestValue;
  }

  async file(name: string): Promise<Uint8Array> {
    const bytes = this.files.get(name);
    if (!bytes) throw new Error(`${name}: not found`);
    return bytes;
  }

  stream(name: string): AsyncIterator<Uint8Array> {
    const file = this.file(name);
    const size = this.pieceBytes;
    let at = 0;
    return {
      async next() {
        const bytes = await file;
        if (at >= bytes.length) return { done: true, value: undefined };
        const piece = bytes.subarray(at, at + size);
        at += size;
        return { done: false, value: piece };
      },
    };
  }
}
