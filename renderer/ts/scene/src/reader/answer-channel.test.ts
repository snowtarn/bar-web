import assert from "node:assert/strict";
import { test } from "node:test";
import { AnswerChannel, AnswerStatus } from "./answer-channel.ts";
import { ANSWER_SLOTS, AnswerChunk, AnswerRing } from "./render-interface.generated.ts";

const AT = 64; // the ring's offset in the test buffer

// A ring and the engine side's way of filling it.
function ring() {
  const buffer = new SharedArrayBuffer(AT + AnswerRing.bytes);
  const view = new DataView(buffer, AT);
  const bytes = new Uint8Array(buffer, AT);
  const engine = {
    written: 0,
    // Writes one chunk into the next slot, then `written`.
    chunk(requestId: number, index: number, count: number, data: Uint8Array, status = 0): void {
      const at = AnswerRing.chunks + (engine.written % ANSWER_SLOTS) * AnswerChunk.bytes;
      view.setUint32(at + AnswerChunk.requestId, requestId, true);
      view.setUint32(at + AnswerChunk.index, index, true);
      view.setUint32(at + AnswerChunk.count, count, true);
      view.setUint32(at + AnswerChunk.length, data.length, true);
      view.setUint32(at + AnswerChunk.status, status, true);
      bytes.set(data, at + AnswerChunk.data);
      view.setUint32(AnswerRing.written, ++engine.written, true);
    },
  };
  const taken = () => view.getUint32(AnswerRing.taken, true);
  return { channel: new AnswerChannel(buffer, AT), engine, taken };
}

const utf8 = (text: string) => new TextEncoder().encode(text);

test("a one-chunk answer is given with its request and its text", () => {
  const { channel, engine } = ring();
  engine.chunk(7, 0, 1, utf8('{"a":1}'));
  assert.deepEqual(channel.take(), [{ requestId: 7, status: AnswerStatus.Ok, text: '{"a":1}' }]);
});

test("nothing is given twice, and the chunks read are counted off in the ring", () => {
  const { channel, engine, taken } = ring();
  engine.chunk(1, 0, 1, utf8("x"));
  channel.take();
  assert.deepEqual(channel.take(), []);
  assert.equal(taken(), 1);
});

test("an answer in chunks is given once its last chunk is there", () => {
  const { channel, engine } = ring();
  engine.chunk(2, 0, 2, utf8("hel"));
  assert.deepEqual(channel.take(), []);
  engine.chunk(2, 1, 2, utf8("lo"));
  assert.deepEqual(channel.take(), [{ requestId: 2, status: AnswerStatus.Ok, text: "hello" }]);
});

test("a character cut between two chunks is read whole", () => {
  const { channel, engine } = ring();
  const bytes = utf8("é"); // two bytes
  engine.chunk(3, 0, 2, bytes.slice(0, 1));
  engine.chunk(3, 1, 2, bytes.slice(1));
  assert.equal(channel.take()[0]?.text, "é");
});

test("answers come in the order they were written, whatever their chunks", () => {
  const { channel, engine } = ring();
  engine.chunk(5, 0, 2, utf8("a"));
  engine.chunk(6, 0, 1, utf8("b"));
  engine.chunk(5, 1, 2, utf8("c"));
  assert.deepEqual(
    channel.take().map((a) => [a.requestId, a.text]),
    [
      [6, "b"],
      [5, "ac"],
    ],
  );
});

test("an answer with no source or that failed has its status and no text", () => {
  const { channel, engine } = ring();
  engine.chunk(8, 0, 1, new Uint8Array(), AnswerStatus.NoSource);
  engine.chunk(9, 0, 1, new Uint8Array(), AnswerStatus.Failed);
  assert.deepEqual(
    channel.take().map((a) => [a.requestId, a.status, a.text]),
    [
      [8, AnswerStatus.NoSource, ""],
      [9, AnswerStatus.Failed, ""],
    ],
  );
});

test("a ring that wrapped is read from where the renderer left off", () => {
  const { channel, engine } = ring();
  for (let i = 0; i < ANSWER_SLOTS; i++) engine.chunk(i, 0, 1, utf8("."));
  assert.equal(channel.take().length, ANSWER_SLOTS);
  engine.chunk(99, 0, 1, utf8("wrapped"));
  assert.deepEqual(
    channel.take().map((a) => a.text),
    ["wrapped"],
  );
});
