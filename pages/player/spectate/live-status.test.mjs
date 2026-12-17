import assert from "node:assert/strict";
import { test } from "node:test";
import {
  behindLive,
  clock,
  endedLive,
  endText,
  liveClock,
  liveEdge,
  liveShort,
  liveText,
  pauseText,
  roughDuration,
  serverClock,
  stopText,
} from "./live-status.mjs";

test("a clock reads minutes and seconds, hours from an hour", () => {
  assert.equal(clock(723), "12:03");
  assert.equal(clock(3723), "1:02:03");
  assert.equal(clock(-5), "0:00");
});

test("a duration is rough", () => {
  assert.equal(roughDuration(42), "about 40 s");
  assert.equal(roughDuration(3500), "about 58 min");
});

test("behind and catching up: the gap, the pace and the time to go", () => {
  const text = liveText({ frame: 30 * 600, fps: 45, liveSeconds: 1800 });
  assert.equal(
    text,
    "game time 10:00 of 30:00, 20:00 behind live, catching up at x1.5: about 40 min at this pace",
  );
});

test("a pace that does not close the gap says so", () => {
  const text = liveText({ frame: 30 * 600, fps: 30, liveSeconds: 1800 });
  assert.match(text, /x1\.0: not catching up/);
});

test("within a few seconds of the battle is live", () => {
  assert.equal(liveText({ frame: 30 * 1000, fps: 30, liveSeconds: 1001 }), "live, game time 16:40");
});

test("without the battle's time it shows the pace and says what it does not know", () => {
  const text = liveText({ frame: 30 * 600, fps: 45, liveSeconds: undefined });
  assert.equal(text, "game time 10:00 at x1.5, live time unknown");
});

test("the battle's time moves on with the page's clock", () => {
  const live = liveClock({ battle: { gameSeconds: 100 } }, 5000);
  assert.equal(live(7000), 102);
  assert.equal(liveClock({ battle: {} }, 0), undefined);
});

test("an ended spectate is told, a running one is not", () => {
  assert.equal(endText({ phase: "ready" }), undefined);
  assert.equal(endText({ phase: "idle", ended: "leave-requested" }), "you have left the battle");
  assert.match(endText({ phase: "failed", error: "locked" }), /locked/);
});

test("behindLive: only a known gap above the live margin", () => {
  assert.equal(behindLive({ frame: 30 * 600, liveSeconds: 1800 }), true);
  assert.equal(behindLive({ frame: 30 * 600, liveSeconds: 602 }), false);
  assert.equal(behindLive({ frame: 30 * 600, liveSeconds: undefined }), false);
});

// The sleep switch's counts after each read: [skipped, slept] pairs.
function edgeAfter(reads, edge = liveEdge(3)) {
  let answer;
  for (const [skipped, slept] of reads) answer = edge.see({ skipped, slept });
  return answer;
}

test("skips mean behind; sleeps without a skip for a while mean the live edge", () => {
  assert.equal(edgeAfter([[0, 0]]), "unknown");
  assert.equal(
    edgeAfter([
      [0, 0],
      [9, 0],
      [20, 1],
    ]),
    "behind",
  );
  const caughtUp = [
    [0, 0],
    [20, 1],
    [20, 5],
    [20, 9],
    [20, 12],
  ];
  assert.equal(edgeAfter(caughtUp.slice(0, 4)), "behind");
  assert.equal(edgeAfter(caughtUp), "edge");
  assert.equal(edgeAfter([...caughtUp, [25, 13]]), "behind");
});

test("counts that do not move (a paused game, no switch) keep the answer", () => {
  const edge = liveEdge(1);
  edgeAfter(
    [
      [0, 0],
      [0, 4],
    ],
    edge,
  );
  assert.equal(edge.see({ skipped: 0, slept: 4 }), "edge");
  assert.equal(edge.see(null), "edge");
});

test("at the live edge an unknown live time is live all the same", () => {
  const text = liveText({ frame: 30 * 600, fps: 30, liveSeconds: undefined, edge: "edge" });
  assert.equal(text, "live, game time 10:00");
  const behind = liveText({ frame: 30 * 600, fps: 90, liveSeconds: undefined, edge: "behind" });
  assert.equal(behind, "game time 10:00, catching up at x3.0");
});

test("at the live edge the battle's time, which counts the loading too, is not believed", () => {
  const text = liveText({ frame: 30 * 600, fps: 30, liveSeconds: 704, edge: "edge" });
  assert.equal(text, "live, game time 10:00");
});

test("a gap larger than a loading time is believed at the edge: a backlog still downloading", () => {
  const text = liveText({ frame: 30 * 600, fps: 30, liveSeconds: 1200, edge: "edge" });
  assert.match(text, /10:00 behind live/);
});

test("the server's frame moves on with the page's clock, for at most one report", () => {
  const seconds = serverClock(30 * 600, 1000);
  assert.equal(seconds(1000), 600);
  assert.equal(seconds(3000), 602);
  assert.equal(seconds(60_000), 606); // no report for a while: a paused game, say
});

test("a measured gap is said as it is, whatever the edge reading", () => {
  const text = liveText({
    frame: 30 * 600,
    fps: 30,
    liveSeconds: 900,
    measured: true,
    edge: "edge",
  });
  assert.match(text, /5:00 behind live/);
  const live = liveText({ frame: 30 * 600, fps: 30, liveSeconds: 601, measured: true });
  assert.equal(live, "live, game time 10:00");
});

test("a paused game says so, and who paused it", () => {
  assert.equal(pauseText({ paused: true, by: "Dilo" }), "paused by Dilo");
  assert.equal(pauseText({ paused: true }), "paused");
  assert.equal(pauseText({ paused: false, by: "Dilo" }), "");
  const text = liveText({
    frame: 30 * 60,
    fps: 0,
    liveSeconds: undefined,
    edge: "edge",
    pause: { paused: true, by: "Dilo" },
  });
  assert.equal(text, "paused by Dilo · live, game time 1:00");
});

test("the bar's short form: live, behind with its pace and time to go, not catching up, unknown", () => {
  assert.equal(liveShort({ frame: 30 * 1000, fps: 30, liveSeconds: 1001 }), "Live · 16:40");
  assert.equal(
    liveShort({ frame: 30 * 600, fps: 90, liveSeconds: 680, measured: true }),
    "1:20 behind · ×3.0 · ~40 s",
  );
  assert.equal(liveShort({ frame: 30 * 600, fps: 30, liveSeconds: 700 }), "1:40 behind · ×1.0");
  assert.equal(liveShort({ frame: 30 * 600, fps: 45, liveSeconds: undefined }), "10:00 · ×1.5");
  const paused = { frame: 30 * 1000, fps: 0, liveSeconds: 1000, pause: { paused: true } };
  assert.equal(liveShort(paused), "Paused · Live · 16:40");
});

test("an engine stopped at the live edge tells the game's likely end, elsewhere a stall", () => {
  const stalled = "engine stopped: no new picture for 12 s";
  assert.equal(stopText(stalled, true), "No new frames from the game. It has most likely ended.");
  assert.equal(stopText(stalled, false), stalled);
  assert.equal(stopText(undefined, true), undefined);
});

test("an engine stopped after the game socket closed tells the connection", () => {
  const stalled = "engine stopped: no new picture for 12 s";
  assert.equal(stopText(stalled, true, true), "The connection to the game closed before its end.");
  assert.equal(stopText(undefined, false, true), undefined);
});

const ENDED_LIVE = { phase: "idle", ended: "battle-ended" };

test("a battle ended live ends the spectate only once the engine has played it or stopped", () => {
  assert.equal(endedLive(ENDED_LIVE), true);
  assert.equal(endedLive({ phase: "idle", ended: "leave-requested" }), false);
  assert.equal(endText(ENDED_LIVE), undefined);
  assert.equal(endText(ENDED_LIVE, true), "the battle has ended");
  assert.equal(endText(ENDED_LIVE, false, true), "the battle has ended");
});

test("a battle ended live tells what is left to watch", () => {
  const behind = { frame: 30 * 600, fps: 30, liveSeconds: 700, ended: true };
  assert.equal(
    liveText(behind),
    "game time 10:00 of 11:40, the battle has ended, 1:40 left to watch",
  );
  assert.equal(liveShort(behind), "Ended · 1:40 left");
  const unknown = { frame: 30 * 600, fps: 30, liveSeconds: undefined, ended: true };
  assert.equal(liveText(unknown), "game time 10:00, the battle has ended, playing the rest");
  assert.equal(liveShort(unknown), "Ended · playing the rest");
});

test("the engine's game over ends the spectate, whatever the lobby says", () => {
  assert.equal(endText(undefined, true), "the battle has ended");
  assert.equal(endText({ phase: "ready" }, true), "the battle has ended");
  assert.equal(endText(undefined), undefined);
});
