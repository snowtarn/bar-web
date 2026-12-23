// A file's bytes while they wait in the page's memory for their reader. The browser hands a
// file over unpacked, about twenty times its size over the link; what is fetched ahead is
// packed again with the browser's own CompressionStream, to about a twelfth of that. So kept
// it needs no second read of the browser's HTTP cache, which in a private window may have
// let the file go.
import { collect } from "./body.ts";

const FORMAT = "deflate-raw";
const PIECE_BYTES = 1 << 16;

type Bytes = Uint8Array<ArrayBuffer>;

export interface Kept {
  bytes: Bytes;
  packed: boolean;
}

// Safari has it since 16.4.
export const canPack = (): boolean => typeof CompressionStream !== "undefined";

// The bytes piece by piece, as they are asked for. Not a Blob's stream: read into a buffer of
// our own (piecesOf), Chrome's now and then gives no first piece and never ends.
function streamOf(bytes: Bytes): ReadableStream<Bytes> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(at, at + PIECE_BYTES));
      at += PIECE_BYTES;
    },
  });
}

export async function pack(bytes: Bytes, onProgress?: () => void): Promise<Kept> {
  const packed = streamOf(bytes).pipeThrough(new CompressionStream(FORMAT));
  return { bytes: await collect(packed, onProgress), packed: true };
}

// A packed file as it was, in pieces unpacked as they are read.
export function unpack(packed: Bytes): ReadableStream<Bytes> {
  return streamOf(packed).pipeThrough(new DecompressionStream(FORMAT));
}
