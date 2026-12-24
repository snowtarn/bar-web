// What a drawn frame allocates in the frame builder with selected
// units' orders drawn: the conformance suite's dump (the 1v1 at frame 11,652)
// with the units of its orders fixture selected, their orders answered from
// the fixture as the engine side would (the answer prepared once, copied into
// the block in place). Its own file, so its own process (as
// projectile-allocation.test.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameBuilder, type ViewSize } from "../frame/frame-builder.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import { Header, OrdersAnswer, OrdersEntry, OrdersStatus } from "../reader/layout.ts";
import { bytesPerCall, FRAME_CALLS } from "../testing/alloc-meter.ts";
import { OrderKind } from "./command-kinds.ts";

const FIXTURES = new URL("../../../../../tests/fixtures/conformance/", import.meta.url);
const SIZE: ViewSize = { width: 640, height: 360, pixelRatio: 1 };
// The frame builder's (frame-allocation.test.ts) and the orders': 297 to 322 bytes measured, run to run.
const BUDGET = 350;

interface Fixture {
  units: Record<
    string,
    {
      commandCount: number;
      commands: { id: number; options: number; paramCount: number; params: number[] }[];
    }
  >;
}

// The orders answer for `ids` (in the request's order), made once: each unit's
// queue in the pool after the last one's.
function answerWords(fixture: Fixture, ids: number[]): Uint32Array {
  const words = new Uint32Array(OrdersAnswer.bytes / 4);
  const bytes = new DataView(words.buffer);
  let first = 0;
  words[OrdersAnswer.count / 4] = ids.length;
  for (const [i, id] of ids.entries()) {
    const unit = fixture.units[id] as Fixture["units"][string];
    const at = OrdersAnswer.entries + i * OrdersEntry.bytes;
    bytes.setUint32(at + OrdersEntry.unitId, id, true);
    bytes.setUint16(at + OrdersEntry.first, first, true);
    bytes.setUint16(at + OrdersEntry.commandsWritten, unit.commands.length, true);
    bytes.setUint8(at + OrdersEntry.status, OrdersStatus.Ok);
    for (const c of unit.commands) writeCommand(bytes, OrdersAnswer.pool + first++ * 32, c);
  }
  words[OrdersAnswer.recordsWritten / 4] = first;
  return words;
}

function writeCommand(
  bytes: DataView,
  at: number,
  c: Fixture["units"][string]["commands"][number],
) {
  bytes.setInt32(at, c.id, true);
  bytes.setUint32(at + 4, c.options, true);
  bytes.setUint32(at + 8, c.paramCount, true);
  for (const [k, p] of c.params.entries()) bytes.setFloat32(at + 12 + 4 * k, p, true);
}

// Answers the block's orders request, if new, as the engine side would.
function responder(block: Uint32Array, words: Uint32Array): () => void {
  const request = (block[Header.ordersRequestOffset / 4] as number) / 4;
  const answer = (block[Header.ordersOffset / 4] as number) / 4;
  let answered = 0;
  return () => {
    const sequence = block[request] as number;
    if (sequence === answered) return;
    answered = sequence;
    const lock = block[answer] as number;
    block.set(words, answer);
    block[answer + OrdersAnswer.requestSequence / 4] = sequence;
    block[answer] = lock + 2;
  };
}

test("with several selected units' orders drawn, a drawn frame allocates no more than its budget", () => {
  const bytes = gunzipSync(readFileSync(new URL("cbb8.block.gz", FIXTURES)));
  const buffer = bytes.buffer.slice(bytes.byteOffset);
  const fixture = JSON.parse(
    readFileSync(new URL("cbb8-orders.json", FIXTURES), "utf8"),
  ) as Fixture;
  const b = new FrameBuilder(new InterfaceReader(buffer, 0));
  const camera = new OrbitCamera();
  const { width, height, squareSize } = b.heightmap;
  camera.fit(0, 0, (width - 1) * squareSize, (height - 1) * squareSize, 0);
  b.build(1000, camera, SIZE);
  const ids = Object.keys(fixture.units).map(Number);
  b.selection.set(ids);
  for (const kind of Object.values(OrderKind)) b.frame.orders.pictures.setCell(kind, kind);
  const respond = responder(new Uint32Array(buffer), answerWords(fixture, ids));
  let now = 1000;
  for (let i = 0; i < 20; i++) {
    respond();
    now += 16;
    b.build(now, camera, SIZE);
  }
  const allocated = bytesPerCall(
    () => {
      respond();
      now += 16;
      b.build(now, camera, SIZE);
    },
    FRAME_CALLS,
    BUDGET,
  );
  assert.ok(b.frame.orders.count > 0, "no order drawn");
  assert.ok(b.frame.orders.pictures.count > 0, "no picture drawn");
  assert.ok(allocated < BUDGET, `${allocated} bytes per frame, budget ${BUDGET}`);
});
