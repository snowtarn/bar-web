// Helpers for tests: a temporary folder and a minimal replay file.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** A new empty folder for one test. */
export const tempDir = (prefix = "replay-") => mkdtempSync(join(tmpdir(), prefix));

export interface MinimalReplay {
  id?: string;
  engine?: string;
  game?: string;
  map?: string;
  seconds?: number; // the game's length in the header
  stream?: Uint8Array[]; // the packets' contents
  players?: string[]; // names, as [PLAYERn] blocks in the start script
}

// A packet: its time, its length and its content.
function packet(content: Uint8Array): Uint8Array {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(content.length, 4);
  return Buffer.concat([head, content]);
}

/** A gzipped demo file: a valid header and start script, and the packets of `stream`. */
export function minimalReplay(r: MinimalReplay = {}): Uint8Array {
  const players = (r.players ?? [])
    .map((name, i) => `[PLAYER${i}]\n{\n  name=${name};\n  accountid=${i + 100};\n}\n`)
    .join("");
  const script = new TextEncoder().encode(
    `[game]\n{\n  gametype=${r.game ?? "Test Game 1"};\n  mapname=${r.map ?? "Test Map"};\n}\n${players}`,
  );
  const header = new Uint8Array(352);
  const view = new DataView(header.buffer);
  header.set(new TextEncoder().encode("spring demofile\0"), 0);
  view.setInt32(16, 5, true);
  view.setInt32(20, header.length, true);
  header.set(new TextEncoder().encode(r.engine ?? "2026.09.03"), 24);
  header.set(Buffer.from(r.id ?? "0123456789abcdef0123456789abcdef", "hex"), 280);
  view.setBigUint64(296, 1795000000n, true);
  view.setInt32(304, script.length, true);
  const stream = Buffer.concat((r.stream ?? []).map(packet));
  view.setInt32(308, stream.length, true);
  view.setInt32(312, r.seconds ?? 0, true);
  return gzipSync(Buffer.concat([header, script, stream]));
}

/** `minimalReplay(r)` written to `dir/name`; its path. */
export function writeReplay(dir: string, name = "game.sdfz", r: MinimalReplay = {}): string {
  const path = join(dir, name);
  writeFileSync(path, minimalReplay(r));
  return path;
}
