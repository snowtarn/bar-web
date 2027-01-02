// A recording written into a folder, with Node's own compressors and hash.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha256Hex } from "../common/hash.ts";
import { compressorNamed } from "./compress.ts";
import type { Output } from "./output.ts";

export function folderOutput(dir: string): Output {
  return {
    write(file, bytes) {
      const path = join(dir, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    },
    sha256: async (bytes) => sha256Hex(bytes),
    compressorNamed,
  };
}
