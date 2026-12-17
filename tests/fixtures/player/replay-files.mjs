// Builders for the tests of the link flow: demo files, rapid packages, and a
// directory handle (the File System Access API's shape) over in-memory files.

import { gzipSync } from "node:zlib";

const HEADER_SIZE = 352;

function packet(payload) {
  const head = new DataView(new ArrayBuffer(8));
  head.setUint32(4, payload.length, true);
  return [new Uint8Array(head.buffer), payload];
}

export function syncResponse(frame, player, checksum) {
  const view = new DataView(new ArrayBuffer(10));
  view.setUint8(0, 33);
  view.setUint8(1, player);
  view.setInt32(2, frame, true);
  view.setUint32(6, checksum, true);
  return new Uint8Array(view.buffer);
}

export function keyframe(frame) {
  const view = new DataView(new ArrayBuffer(5));
  view.setUint8(0, 1);
  view.setInt32(1, frame, true);
  return new Uint8Array(view.buffer);
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// An unpacked demo file with the given start script and stream packets.
export function demoBytes({ version = "2026.09.03", script, payloads }) {
  const header = new Uint8Array(HEADER_SIZE);
  const view = new DataView(header.buffer);
  header.set(new TextEncoder().encode("spring demofile"), 0);
  view.setInt32(20, HEADER_SIZE, true);
  header.set(new TextEncoder().encode(version), 24);
  const scriptBytes = new TextEncoder().encode(script);
  const stream = concat(payloads.flatMap(packet));
  view.setInt32(304, scriptBytes.length, true);
  view.setInt32(308, stream.length, true);
  return concat([header, scriptBytes, stream]);
}

// An unpacked .sdp: [{name, md5 (hex), size}].
export function sdpBytes(files) {
  return concat(
    files.flatMap(({ name, md5, size, crc32 = 0 }) => {
      const nameBytes = new TextEncoder().encode(name);
      const tail = new DataView(new ArrayBuffer(24));
      for (const [i, h] of md5.match(/../g).entries()) tail.setUint8(i, Number.parseInt(h, 16));
      tail.setUint32(16, crc32);
      tail.setUint32(20, size);
      return [Uint8Array.of(nameBytes.length), nameBytes, new Uint8Array(tail.buffer)];
    }),
  );
}

export const gzip = (bytes) => new Blob([gzipSync(bytes)]);

function notFound(name) {
  return new DOMException(`${name} not found`, "NotFoundError");
}

// A read-only directory handle over {"a/b.txt": Blob | string}.
export function directoryHandle(files, prefix = "") {
  const under = (name) => `${prefix}${name}`;
  return {
    async getDirectoryHandle(name) {
      const dir = `${under(name)}/`;
      if (!Object.keys(files).some((path) => path.startsWith(dir))) throw notFound(name);
      return directoryHandle(files, dir);
    },
    async getFileHandle(name) {
      const data = files[under(name)];
      if (data === undefined) throw notFound(name);
      return { getFile: async () => new Blob([data]) };
    },
  };
}
