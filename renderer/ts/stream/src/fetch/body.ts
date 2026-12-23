// Reading a body: in pieces as they come, or whole.

const PIECE_BYTES = 1 << 16;

// A body's pieces, each valid until the next is asked for: read into one buffer
// that is used again (a byte stream lets the reader bring its own), where the
// browser does; else the pieces it makes.
export function piecesOf(body: ReadableStream<Uint8Array>): () => Promise<Uint8Array | null> {
  try {
    const reader = body.getReader({ mode: "byob" });
    let buffer = new ArrayBuffer(PIECE_BYTES);
    return async () => {
      const { done, value } = await reader.read(new Uint8Array(buffer));
      if (value) buffer = value.buffer;
      return done ? null : value;
    };
  } catch {
    const reader = body.getReader();
    return async () => {
      const { done, value } = await reader.read();
      return done ? null : value;
    };
  }
}

// A body's bytes, piece by piece as they come (each piece is progress: a body that is
// read whole in one call shows none, and a large file on a slow link looks stalled).
export async function collect(
  body: ReadableStream<Uint8Array> | null,
  onProgress: () => void = () => {},
): Promise<Uint8Array<ArrayBuffer>> {
  const pieces: Uint8Array[] = [];
  let length = 0;
  const reader = body?.getReader();
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true, value: undefined };
    if (done) break;
    pieces.push(value);
    length += value.length;
    onProgress();
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    bytes.set(piece, at);
    at += piece.length;
  }
  return bytes;
}
