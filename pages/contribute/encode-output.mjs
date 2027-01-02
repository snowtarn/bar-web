// Where the encoder writes to in the page (tools/replay/src/encode/output.ts): blobs, which the
// browser holds outside the worker's memory.

import { hex } from "../player/data/bytes.mjs";

export async function sha256(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

const BROTLI = /^brotli-(\d+)$/;

// `pack`: brotli.mjs brotliEncoder's. `files`: path to Blob, in the order written.
export function blobOutput(pack) {
  const files = new Map();
  return {
    files,
    sha256,
    write: (file, bytes) => files.set(file, new Blob([bytes])),
    compressorNamed(name) {
      const quality = Number(BROTLI.exec(name)?.[1]);
      if (!quality) throw new Error(`no compressor ${name}`);
      return { name, compress: async (bytes) => pack(bytes, quality) };
    },
  };
}
