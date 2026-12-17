import assert from "node:assert/strict";
import { test } from "node:test";
import { RepeatSampler, WINDOW_MS } from "./repeat-sampler.mjs";

const error = (frame) =>
  `\x1b[90m[t=00:01:00.000000][f=${frame}] \x1b[39mError: [LuaRules] callin=UnitCreated failed`;
const TRACE = ["stack traceback:", '\t[string "LuaRules/gadgets.lua"]:1145: in function'];

// A sampler keeping 2 a minute, on a clock the test moves.
function sampler() {
  const clock = { ms: 0 };
  return { clock, repeats: new RepeatSampler(() => clock.ms, 2) };
}

// Every line a run of `n` errors with their tracebacks logs.
function errors(repeats, n) {
  const logged = [];
  for (let i = 0; i < n; i++)
    for (const line of [error(1000 + i), ...TRACE]) logged.push(...repeats.accept(line));
  return logged;
}

test("other lines and their continuations pass unchanged", () => {
  const { repeats } = sampler();
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(repeats.accept("[t=00:00:01.0][f=0000001] Loading map"), [
      "[t=00:00:01.0][f=0000001] Loading map",
    ]);
    assert.deepEqual(repeats.accept("  [A] ArchiveScanner"), ["  [A] ArchiveScanner"]);
  }
});

test("the first errors of a minute are kept with their tracebacks", () => {
  const { repeats } = sampler();
  assert.equal(errors(repeats, 2).length, 6);
});

test("the rest of the minute is left out, tracebacks too", () => {
  const { repeats } = sampler();
  assert.equal(errors(repeats, 10).length, 6);
});

test("errors that differ only in numbers count as one kind", () => {
  const { repeats } = sampler();
  errors(repeats, 3);
  assert.deepEqual(repeats.drain(), [
    "[page] 1 more in that minute, left out with their tracebacks: Error: [LuaRules] callin=UnitCreated failed",
  ]);
});

test("a minute over says how many were left out, and the next keeps its first again", () => {
  const { clock, repeats } = sampler();
  errors(repeats, 5);
  clock.ms = WINDOW_MS;
  assert.match(repeats.due()[0], /^\[page\] 3 more in that minute/);
  assert.equal(errors(repeats, 2).length, 6);
});

test("an error coming after its minute is over brings the count with it", () => {
  const { clock, repeats } = sampler();
  errors(repeats, 3);
  clock.ms = WINDOW_MS;
  const logged = repeats.accept(error(2000));
  assert.equal(logged.length, 2);
  assert.match(logged[0], /^\[page\] 1 more/);
  assert.equal(logged[1], error(2000));
});

test("a minute with nothing left out says nothing", () => {
  const { clock, repeats } = sampler();
  errors(repeats, 2);
  clock.ms = WINDOW_MS;
  assert.deepEqual(repeats.due(), []);
});
