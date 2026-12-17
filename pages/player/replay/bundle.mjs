// Many small files as one Blob: each File read costs a round trip to the owning process
// (0.5 ms or more) and the game has 18,000 pool files. A Blob of Files holds references, not
// copies, so one large read covers many neighbouring files.

// blobs: [{name, data: File}] as WORKERFS takes them.
export function bundleBlobs(blobs) {
  const blob = new Blob(blobs.map((b) => b.data));
  const offsets = new Map();
  let offset = 0;
  const placed = blobs.map(({ name, data }) => {
    const file = new File([blob.slice(offset, offset + data.size)], name, {
      lastModified: data.lastModified,
    });
    offsets.set(file, offset);
    offset += data.size;
    return { name, data: file };
  });
  return { blobs: placed, blob, size: offset, offsets };
}

export function placeRead(bundle, file, position, length) {
  const offset = bundle.offsets.get(file);
  if (offset === undefined) return null;
  const inFile = Math.max(0, Math.min(length, file.size - position));
  return { position: offset + position, length: inFile };
}
