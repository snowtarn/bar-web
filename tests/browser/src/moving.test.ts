import assert from "node:assert/strict";
import { test } from "node:test";
import { type Clock, Movement, type Seen, whileMoving, withoutTimes } from "./moving.ts";

const LIMITS = { stillMs: 60_000, limitMs: 600_000 };
const NEVER = new Promise<never>(() => {});

// A clock that jumps to the end of every sleep, `lag` later than asked.
function fakeClock(lag = 0) {
  let time = 0;
  const clock: Clock = {
    now: () => time,
    sleep: async (ms) => {
      time += ms + lag;
    },
  };
  return clock;
}

const frame = (n: number): Seen => ({ counts: { frame: n }, said: [] });
const says = (line: string): Seen => ({ counts: {}, said: [line] });

const giveUp = (look: () => Seen, clock = fakeClock()) =>
  whileMoving(NEVER, { look, limits: LIMITS, clock }).then(
    () => assert.fail("it was not given up"),
    (error: Error) => ({ message: error.message, at: clock.now() }),
  );

test("the work's result ends the wait", async () => {
  const work = Promise.resolve("done");
  assert.equal(await whileMoving(work, { look: () => frame(0), limits: LIMITS }), "done");
});

test("the work's failure ends the wait", async () => {
  const work = Promise.reject(new Error("Target crashed"));
  await assert.rejects(whileMoving(work, { look: () => frame(0), limits: LIMITS }), /crashed/);
});

test("work that never moves is given up after the still time", async () => {
  const { message, at } = await giveUp(() => frame(0));
  assert.equal(at, LIMITS.stillMs);
  assert.equal(message, "nothing moved for 60 s; last moved at 0 s: nothing");
});

test("work that stops is given up a still time after its last move, and says what that was", async () => {
  const clock = fakeClock();
  const { message, at } = await giveUp(() => frame(Math.min(clock.now() / 1000, 100)), clock);
  assert.equal(at, 100_000 + LIMITS.stillMs);
  assert.equal(message, "nothing moved for 60 s; last moved at 100 s: frame 100");
});

test("slow work that keeps moving is given up only at the limit", async () => {
  const clock = fakeClock();
  const everyFifty = () => frame(Math.floor(clock.now() / 50_000));
  const { message, at } = await giveUp(everyFifty, clock);
  assert.equal(at, LIMITS.limitMs);
  assert.match(message, /^not done after 600 s; last moved at 600 s: frame 12$/);
});

test("a machine that stood still is not held against the work", async () => {
  const { at } = await giveUp(() => frame(0), fakeClock(9000));
  assert.equal(at, 300_000); // 30 looks, 10 s apart, each counted as 2 s
});

test("what the look throws ends the wait at once", async () => {
  const { message, at } = await giveUp(() => {
    throw new Error("the server is gone");
  }, fakeClock());
  assert.equal(message, "the server is gone");
  assert.equal(at, 1000);
});

test("moving work says so once a minute, still work says nothing", async () => {
  const clock = fakeClock();
  const told: string[] = [];
  const look = () => frame(Math.min(Math.floor(clock.now() / 1000), 130));
  const watching = { look, limits: LIMITS, clock, tell: (line: string) => told.push(line) };
  await assert.rejects(whileMoving(NEVER, watching));
  assert.deepEqual(told, ["moving after 60 s: frame 60", "moving after 120 s: frame 120"]);
});

test("a count that falls or repeats is no movement", () => {
  const movement = new Movement();
  assert.ok(movement.see(frame(5)));
  assert.ok(!movement.see(frame(3)));
  assert.ok(!movement.see(frame(5)));
  assert.ok(movement.see(frame(6)));
});

test("a page that goes back and forth between two lines stands still", () => {
  const movement = new Movement();
  assert.ok(movement.see(says("trying again")));
  assert.ok(movement.see(says("loading")));
  assert.ok(!movement.see(says("trying again")));
});

test("a line that only counts its seconds is the same line", () => {
  const movement = new Movement();
  const line = (at: string, spent: string) =>
    says(`[load 23:26:${at} +10.0 s] checking files: ${spent} (loading for ${spent})`);
  assert.ok(movement.see(line("39.124", "5.0 s")));
  assert.ok(!movement.see(line("44.127", "10.0 s")));
  assert.ok(!movement.see(line("59.127", "1 min 10 s")));
});

test("a download's line moves with its bytes, not with its rate", () => {
  const line = (bytes: string, rate: string) =>
    withoutTimes(`received ${bytes} MiB of 40 MiB | speed: ${rate} MiB/s now, about 2 min left`);
  assert.equal(line("12", "3.1"), line("12", "0.4"));
  assert.notEqual(line("12", "3.1"), line("13", "3.1"));
});
