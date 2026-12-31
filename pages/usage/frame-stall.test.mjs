import assert from "node:assert/strict";
import { test } from "node:test";
import { frameStall, scriptName } from "./frame-stall.mjs";

const ORIGIN = "https://site.example";
const script = (fields) => ({
  duration: 900,
  pauseDuration: 0,
  sourceURL: `${ORIGIN}/code/player/page-AB12.mjs`,
  sourceCharPosition: 120,
  sourceFunctionName: "draw",
  ...fields,
});
const held = (scripts) => ({ duration: 1200.4, blockingDuration: 1100.2, scripts });

test("a frame of a second or more is a stall, held if tasks held the thread for most of it", () => {
  const kind = (duration, blockingDuration) => frameStall({ duration, blockingDuration })?.kind;
  assert.equal(kind(1000, 950), "held-frame"); // one task all through
  assert.equal(kind(1200, 0), "late-frame");
  assert.equal(kind(6000, 1100), "late-frame");
  assert.equal(kind(900, 850), undefined);
});

test("a stall says how long it was and how long tasks held it", () => {
  assert.deepEqual(frameStall(held([])), { kind: "held-frame", ms: 1200, held: 1100 });
});

test("a stall names its longest script, and how long scripts paused", () => {
  const short = script({ duration: 20, pauseDuration: 5, sourceFunctionName: "tick" });
  const stall = frameStall(held([short, script()]), { origin: ORIGIN });
  assert.equal(stall.script, "page-AB12.mjs:120 draw");
  assert.equal(stall.script_ms, 900);
  assert.equal(stall.paused, 5);
});

test("a frame in which the browser asked about leaving is no freeze of the page's own", () => {
  assert.equal(frameStall(held([]), { asked: true }).kind, "question");
});

test("only our own scripts are named", () => {
  const name = (fields) => scriptName(script(fields), ORIGIN);
  assert.equal(name({ sourceFunctionName: "" }), "page-AB12.mjs:120");
  assert.equal(name({ sourceURL: "chrome-extension://abc/secret.js" }), "other");
  assert.equal(name({ sourceURL: "" }), undefined);
});
