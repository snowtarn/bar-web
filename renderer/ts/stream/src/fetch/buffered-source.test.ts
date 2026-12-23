import assert from "node:assert/strict";
import { test } from "node:test";
import { bufferManifest, main } from "../testing/buffer-manifest.ts";
import { FakeClock, FakeNetwork, settle } from "../testing/fake-network.ts";
import { BufferedSource, type UrlSource } from "./buffered-source.ts";
import { pack } from "./packed.ts";
import { MemorySource } from "./source.ts";

// A source in memory with one chunk file, its URLs as plain names.
function inner(): UrlSource {
  const files = new Map([[main(0), Uint8Array.of(1, 2, 3)]]);
  const memory = new MemorySource(bufferManifest([3]), files);
  return Object.assign(memory, {
    url: (name: string) => new URL(`http://x/${name}`),
    report: () => ({
      requests: 0,
      failed: 0,
      inFlight: 0,
      inFlightMs: 0,
      lastName: null,
      lastMs: null,
      lastBytes: null,
      lastError: null,
    }),
  });
}

function setup() {
  const clock = new FakeClock();
  const net = new FakeNetwork(clock);
  return { net, source: new BufferedSource(inner(), net, clock) };
}

test("the buffer comes with the manifest", async () => {
  const { source } = setup();
  assert.equal(source.buffer, null);
  await source.manifest();
  assert.ok(source.buffer);
});

test("a whole file fetched for its reader is handed over, not read again", async () => {
  const { net, source } = setup();
  await source.manifest();
  let read: Uint8Array | null = null;
  source.file(main(0)).then((bytes) => {
    read = bytes;
  });
  await settle();
  assert.equal(read, null);
  assert.deepEqual(net.open, [`http://x/${main(0)}`]);
  net.finish(`http://x/${main(0)}`, 3, 0, Uint8Array.of(7));
  await settle();
  assert.deepEqual(read, Uint8Array.of(7));
});

test("a file fetched ahead is handed over once, then read from the cache", async () => {
  const { net, source } = setup();
  await source.manifest();
  source.buffer?.ready(main(0));
  net.finish(`http://x/${main(0)}`, 3, 0, Uint8Array.of(7));
  await settle();
  assert.deepEqual(await source.file(main(0)), Uint8Array.of(7));
  assert.deepEqual(await source.file(main(0)), Uint8Array.of(1, 2, 3));
});

test("a stream waits for its file to be held, then reads the fetched bytes", async () => {
  const { net, source } = setup();
  await source.manifest();
  const body = source.stream(main(0));
  const first = body.next();
  await settle();
  net.finish(`http://x/${main(0)}`, 3, 0, Uint8Array.of(7));
  assert.deepEqual((await first).value, Uint8Array.of(7));
  assert.equal((await body.next()).done, true);
});

// What a reader gets of a file that the buffer kept packed.
async function readPacked<T>(read: (source: BufferedSource) => Promise<T>): Promise<T> {
  const { net, source } = setup();
  await source.manifest();
  const got = read(source);
  await settle();
  net.finish(`http://x/${main(0)}`, 3, 0, await pack(Uint8Array.of(7, 8)));
  return got;
}

test("a file kept packed is handed over unpacked, whole or as a stream", async () => {
  assert.deepEqual(await readPacked((s) => s.file(main(0))), Uint8Array.of(7, 8));
  const piece = await readPacked((s) => s.stream(main(0)).next());
  assert.deepEqual(piece.value, Uint8Array.of(7, 8));
});
