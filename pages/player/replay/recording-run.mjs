// A run that records the game (an engine with the recorder linked in): its settings, the raw
// recording in the browser's private file system and what is told of it at the end. The engine's
// writes go straight to the file, so that a recording of gigabytes is never held in memory.

import { CHECKSUMS, REDUCED_SETTINGS } from "./engine-fs.mjs";
import { createSha256 } from "./sha256.mjs";

const RECORD_PATH = "/record/raw.gz"; // by its name the recorder compresses it
const SEEK_CUR = 1;
const SEEK_END = 2;

// As the replay tool's recording run has them (tools/replay/src/record/record.ts), in less memory.
export const RECORDING_SETTINGS = Object.freeze({
  ...REDUCED_SETTINGS,
  RenderInterfaceLuaUI: "0",
  BarRecordSpeed: "1000",
  BarRecordQuitFrames: "300",
  BarChecksumFile: CHECKSUMS,
  BarRecordFile: RECORD_PATH,
});

// A new, empty file `name` at the root of the page's private file system.
async function emptyFile(name, storage) {
  const root = await storage.getDirectory();
  const file = await root.getFileHandle(name, { create: true });
  const handle = await file.createSyncAccessHandle();
  handle.truncate(0);
  return { file, handle }; // the file too: without it the browser may forget the handle's answer
}

function seek(stream, offset, whence, size) {
  const from = whence === SEEK_CUR ? stream.position : whence === SEEK_END ? size : 0;
  return from + offset;
}

// `write(bytes, position)` takes the engine's writes to RECORD_PATH, `size()` tells what came.
function mountFile({ FS }, { write, size }) {
  FS.mkdirTree(RECORD_PATH.slice(0, RECORD_PATH.lastIndexOf("/")));
  FS.writeFile(RECORD_PATH, "");
  const { node } = FS.lookupPath(RECORD_PATH);
  node.stream_ops = {
    ...node.stream_ops,
    write: (_stream, buffer, offset, length, position) =>
      write(buffer.subarray(offset, offset + length), position),
    llseek: (stream, offset, whence) => seek(stream, offset, whence, size()),
  };
}

// mount(module) before the engine starts, close() once it has ended: {bytes, sha256}.
export async function openRecording(name, storage = navigator.storage) {
  const opened = await emptyFile(name, storage);
  const hash = createSha256();
  let bytes = 0;
  function write(data, position) {
    if (position !== bytes) throw new Error("the recorder wrote out of order");
    const copy = data.slice(); // the engine's memory is shared, which the file refuses
    const written = opened.handle.write(copy, { at: position });
    if (written !== copy.length) throw new Error("QuotaExceededError: the recording does not fit");
    hash.update(copy);
    bytes += written;
    return written;
  }
  return {
    mount: (module) => mountFile(module, { write, size: () => bytes }),
    close() {
      opened.handle.close(); // flushes
      return { bytes, sha256: hash.digest() };
    },
  };
}
