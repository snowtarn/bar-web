// Encodes a raw recording of the page's private file system (encode-package.mjs).
// Takes {record, replayFile, fileName, checksums}, tells {read: bytes, of: bytes} at times, and
// at the end {done: {blob, sha256}} or {error: text}.

import { errorText } from "../player/replay/error-text.mjs";
import { brotliEncoder } from "./brotli/brotli.mjs";
import { encodePackage } from "./encode-package.mjs";

const TELL_MS = 500;
const WASM = new URL("./brotli/brotli.wasm", import.meta.url);

async function recordingFile(name) {
  const root = await navigator.storage.getDirectory();
  return (await root.getFileHandle(name)).getFile();
}

function teller(of) {
  let told = 0;
  return (read) => {
    if (performance.now() - told < TELL_MS) return;
    told = performance.now();
    postMessage({ read, of });
  };
}

async function encode({ record, ...game }) {
  const pack = await brotliEncoder(await (await fetch(WASM)).arrayBuffer());
  const raw = await recordingFile(record);
  return encodePackage({ raw, ...game }, { pack, onRead: teller(raw.size) });
}

self.onmessage = async ({ data }) => {
  try {
    postMessage({ done: await encode(data) });
  } catch (error) {
    postMessage({ error: errorText(error) });
  }
};
