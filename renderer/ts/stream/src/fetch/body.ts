// Reading a body whole.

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
