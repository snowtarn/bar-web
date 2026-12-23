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
  file(name: string): Promise<Uint8Array>;
  report?(): FetchReport;
  // The playback buffer that decides what is fetched when, if the source has one.
  readonly buffer?: PlaybackBuffer | null;
}

// A source over files held in memory (tests).
export class MemorySource implements Source {
  readonly files: Map<string, Uint8Array>;
  private readonly manifestValue: Manifest;

  constructor(manifest: Manifest, files: Map<string, Uint8Array>) {
    this.manifestValue = manifest;
    this.files = files;
  }

  async manifest(): Promise<Manifest> {
    return this.manifestValue;
  }

  async file(name: string): Promise<Uint8Array> {
    const bytes = this.files.get(name);
    if (!bytes) throw new Error(`${name}: not found`);
    return bytes;
  }
}
