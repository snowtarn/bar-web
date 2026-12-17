// Content-hashed names of a built site's files: "name-HASH.ext" with eight base32 characters of
// the SHA-256, as esbuild names its chunks. Browsers may keep these for good.
import { createHash } from "node:crypto";
import { basename, dirname, extname, join } from "node:path/posix";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const HASH_LENGTH = 8;

export function contentHash(bytes: string | Uint8Array): string {
  const digest = createHash("sha256").update(bytes).digest();
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of digest) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < HASH_LENGTH) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length === HASH_LENGTH) break;
  }
  return out;
}

// "a/b.css" -> "a/b-HASH.css".
export function hashedPath(path: string, bytes: string | Uint8Array): string {
  const ext = extname(path);
  return join(dirname(path), `${basename(path, ext)}-${contentHash(bytes)}${ext}`);
}

// Files in an engine build's folder count as hashed: the folder carries the package's hash and
// its script's policy hash (engine-site.ts engineFolder). The site's manifest there does not.
export function isHashed(path: string): boolean {
  const engineFile =
    /^\/?engine\/[^/]+-[0-9a-f]{12}(?:-[A-Z2-7]{8})?\/(?:wasm32\/)?(?!manifest\.json$)[^/]+$/;
  if (engineFile.test(path)) return true;
  return /-[A-Z2-7]{8}\.[a-z]+$/.test(basename(path));
}
