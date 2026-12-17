import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CAPS,
  causeChain,
  errorDetail,
  logTail,
  signature,
  stackFrames,
  withoutOrigin,
} from "./error-detail.mjs";

const ORIGIN = "https://bar.example";
const CHROME = `TypeError: Cannot read properties of null (reading 'base')
    at load (https://bar.example/code/watch-AB12.js?v=3:10:20)
    at async start (https://bar.example/code/watch-AB12.js:30:5)
    at spring.wasm.CGame::Update (wasm://wasm/0a1b2c3d:wasm-function[123]:0x4567)`;
const SAFARI = `load@https://bar.example/code/watch-AB12.js:10:20
start@https://bar.example/code/watch-AB12.js#x:30:5`;

test("a stack's frames without the page's origin and queries, in Chrome's and Safari's form", () => {
  assert.equal(
    stackFrames(CHROME, ORIGIN),
    "load (/code/watch-AB12.js:10:20)\nasync start (/code/watch-AB12.js:30:5)\nspring.wasm.CGame::Update (wasm://wasm/0a1b2c3d:wasm-function[123]:0x4567)",
  );
  assert.equal(
    stackFrames(SAFARI, ORIGIN),
    "load@/code/watch-AB12.js:10:20\nstart@/code/watch-AB12.js:30:5",
  );
  assert.equal(stackFrames(undefined, ORIGIN), "");
});

test("another origin's addresses stay, without their queries", () => {
  assert.equal(
    withoutOrigin("https://data.example/a.png?x=1 failed", ORIGIN),
    "https://data.example/a.png failed",
  );
});

test("a stack is capped in frames and size", () => {
  const long = Array.from(
    { length: 100 },
    (_, i) => `    at f${i} (${ORIGIN}/${"x".repeat(200)}.js:1:1)`,
  ).join("\n");
  const frames = stackFrames(long, ORIGIN);
  assert.ok(frames.length <= CAPS.stack);
  assert.ok(frames.split("\n").length <= CAPS.frames);
});

test("an error's class, whole message, stack, causes and signature", () => {
  const root = new RangeError("offset 12 out of range");
  const error = new Error(`load failed: ${"m".repeat(300)}`, {
    cause: new TypeError("bad", { cause: root }),
  });
  const detail = errorDetail("load", error, ORIGIN);
  assert.equal(detail.class, "Error");
  assert.equal(detail.message.length, 313);
  assert.match(detail.stack, /error-detail\.test\.mjs:\d+:\d+/);
  assert.equal(detail.cause, "TypeError: bad <- RangeError: offset 12 out of range");
  assert.match(detail.sig, /^[0-9a-f]{8}$/);
});

test("a thrown string or object is an error too", () => {
  assert.deepEqual(errorDetail("rejection", "plain", ORIGIN).message, "plain");
  assert.equal(errorDetail("rejection", { message: "obj" }, ORIGIN).message, "obj");
  assert.equal(errorDetail("device-lost", { message: "unknown" }, ORIGIN).class, undefined);
  assert.equal(causeChain(new Error("x")), undefined);
});

test("the signature ignores numbers and line positions, not the kind or the place", () => {
  const a = signature("error", "index 3", "f (/a.js:1:2)");
  assert.equal(a, signature("error", "index 7", "f (/a.js:9:9)"));
  assert.notEqual(a, signature("rejection", "index 3", "f (/a.js:1:2)"));
  assert.notEqual(a, signature("error", "index 3", "g (/a.js:1:2)"));
});

test("a log's last lines, capped", () => {
  const lines = Array.from({ length: 50 }, (_, i) => `line ${i} ${"x".repeat(150)}`);
  const tail = logTail(lines, ORIGIN);
  assert.ok(tail.length <= CAPS.log);
  assert.match(tail, /line 49/);
  assert.equal(logTail([], ORIGIN), undefined);
});
