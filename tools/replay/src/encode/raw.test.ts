import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { LAYOUT_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import {
  checkInterfaceVersion,
  parseFrame,
  parseHeader,
  RAW_MAGIC,
  RAW_VERSION,
  readRaw,
} from "./raw.ts";
import { rawFileStream } from "./raw-file.ts";

const words = (...w: number[]) => new Uint8Array(Uint32Array.from(w).buffer);

// A raw file: header, then one frame with two patches.
function rawFile(): Uint8Array {
  const header = words(RAW_MAGIC, RAW_VERSION, LAYOUT_VERSION, 4096, 0, 0, 0, 0);
  const frame = words(16 + 8 + 4 + 8 + 8, 7, 2, 0, 44, 4, 1, 100, 8, 11, 12);
  const out = new Uint8Array(header.length + frame.length);
  out.set(header);
  out.set(frame, header.length);
  return out;
}

test("the header names the interface version and the block's size", () => {
  assert.deepEqual(parseHeader(rawFile()), {
    rawVersion: RAW_VERSION,
    interfaceVersion: LAYOUT_VERSION,
    blockBytes: 4096,
    additions: 0,
  });
  assert.throws(() => parseHeader(new Uint8Array(32)), /magic/);
});

test("the header names what the block says beyond its layout version", () => {
  const header = words(RAW_MAGIC, RAW_VERSION, LAYOUT_VERSION, 4096, 1, 0, 0, 0);
  assert.equal(parseHeader(header).additions, 1);
});

const otherHeader = (raw: number, version: number) =>
  words(RAW_MAGIC, raw, version, 4096, 0, 0, 0, 0);

test("a recording of another raw format is refused", () => {
  assert.throws(
    () => parseHeader(otherHeader(RAW_VERSION + 1, LAYOUT_VERSION)),
    /raw recording version/,
  );
});

test("a recording of another interface version gives its header, but not its frames", () => {
  const header = parseHeader(otherHeader(RAW_VERSION, LAYOUT_VERSION - 1));
  assert.equal(header.interfaceVersion, LAYOUT_VERSION - 1);
  assert.throws(() => checkInterfaceVersion(header), /render interface/);
  assert.doesNotThrow(() => checkInterfaceVersion(parseHeader(rawFile())));
});

test("a frame record is its patches, each at its offset", () => {
  const frame = parseFrame(rawFile().subarray(32));
  assert.equal(frame.frame, 7);
  assert.deepEqual(
    frame.patches.map((p) => [p.offset, Array.from(p.bytes)]),
    [
      [44, [1, 0, 0, 0]],
      [100, [11, 0, 0, 0, 12, 0, 0, 0]],
    ],
  );
});

test("a record carries track entries after its patches", () => {
  const record = words(
    16 + 8 + 4 + 12 + 8,
    9,
    1,
    1,
    44,
    4,
    1,
    3,
    1,
    6,
    7 | (8 << 8) | (9 << 16),
    10,
  );
  const frame = parseFrame(record);
  assert.deepEqual(
    frame.tracks.map((t) => [t.kind, t.key, Array.from(t.bytes)]),
    [[3, 1, [7, 8, 9, 0, 10, 0]]],
  );
});

test("records split across the stream's chunks are put together", async () => {
  const bytes = rawFile();
  async function* chunks() {
    for (let at = 0; at < bytes.length; at += 5) yield bytes.subarray(at, at + 5);
  }
  const items = [];
  for await (const item of readRaw(chunks())) items.push(item);
  assert.equal(items.length, 2);
  assert.equal("patches" in (items[1] ?? {}) ? (items[1] as { frame: number }).frame : -1, 7);
});

test("a file that ends inside a record is an error", async () => {
  const bytes = rawFile().subarray(0, 40);
  async function* chunks() {
    yield bytes;
  }
  await assert.rejects(async () => {
    for await (const _ of readRaw(chunks()));
  }, /ends inside a frame record/);
});

// A gzipped raw file still being recorded (no .complete marker) in a new directory.
async function withRecording(body: (path: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "raw-"));
  try {
    const path = join(dir, "raw.gz");
    writeFileSync(path, gzipSync(rawFile()));
    await body(path);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("a reader of a file being recorded may stop early: the file is let go", async () => {
  await withRecording(async (path) => {
    for await (const _ of rawFileStream(path, true)) break;
  });
});

test("a recording whose writer failed is an error to its reader", async () => {
  await withRecording(async (path) => {
    writeFileSync(`${path}.failed`, "");
    await assert.rejects(async () => {
      for await (const _ of rawFileStream(path, true));
    }, /failed/);
  });
});
