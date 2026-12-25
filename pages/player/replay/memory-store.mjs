// A download (download.mjs) kept in memory: a file on its way into a pack, or one read once.

import { downloadFile } from "./download.mjs";
import { bundleProblem, problemWith } from "./verify-file.mjs";

export function memoryStore({ full = false } = {}) {
  let chunks = [];
  return {
    async open() {
      chunks = [];
      let size = 0;
      return {
        write(chunk) {
          chunks.push(chunk);
          size += chunk.length;
        },
        finish: () => size,
        close() {},
      };
    },
    async verify(entry, written) {
      const problem = await problemWith(new File(chunks, "download"), entry, written, { full });
      return problem ?? (entry.bundle ? bundleProblem(joined(chunks), entry.bundle.sha256) : null);
    },
    bytes: () => joined(chunks),
  };
}

function joined(chunks) {
  if (chunks.length === 1) return chunks[0];
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

// A file the load needs beside its game files. options: downloadFile's.
export async function downloadBytes(url, options) {
  const store = memoryStore();
  await downloadFile({ path: url, url }, store, options);
  return store.bytes();
}

export const downloadText = async (url, options) =>
  new TextDecoder().decode(await downloadBytes(url, options));
