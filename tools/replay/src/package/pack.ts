// The package an encoded recording makes (pages/player/data/recording-package.mjs), of which only
// the SHA-256 is wanted here: two recordings of a game are the same when it is.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CHECKSUMS,
  checksumsUpTo,
  packageParts,
} from "../../../../pages/player/data/recording-package.mjs";
import { storedManifest } from "../publish/recording-manifest.ts";
import { MANIFEST, namedFiles } from "./contents.ts";

/** The package of the recording the encoder wrote into `dir`, by parts; `checksums`: the text of
 * the engine's checksum file. */
export async function packageOf(dir: string, checksums: string): Promise<Uint8Array[]> {
  const m = await storedManifest(dir);
  const files: [string, Uint8Array][] = [
    [CHECKSUMS, new TextEncoder().encode(checksumsUpTo(checksums, m.frames.last))],
  ];
  for (const path of [MANIFEST, ...namedFiles(m).keys()])
    files.push([path, await readFile(join(dir, path))]);
  return packageParts(files);
}

export function packageHash(parts: Uint8Array[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex");
}
