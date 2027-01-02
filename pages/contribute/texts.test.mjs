import assert from "node:assert/strict";
import { test } from "node:test";
import {
  finishedText,
  gameText,
  REFUSED,
  STOPPED,
  stageText,
  timeText,
  totalsText,
  waitText,
} from "./texts.mjs";

test("numbers read as a person says them", () => {
  assert.equal(finishedText(0), "This browser has not finished a game yet.");
  assert.equal(finishedText(1), "This browser has finished 1 game.");
  assert.equal(gameText({ players: 2, minutes: 0.2 }), "2 players, 1 minute long");
  assert.equal(timeText(null), "");
  assert.equal(timeText(59), "less than a minute left");
  assert.equal(timeText(170), "about 3 minutes left");
});

test("a step tells its share where it has one", () => {
  assert.equal(stageText({ stage: "load" }), "Starting the game");
  assert.equal(stageText({ stage: "record", share: 0.999 }), "Recording, 99%");
  const download = { stage: "download", share: 0.3, bytes: 61.7e6 };
  assert.equal(stageText(download), "Downloading the game's files, 62 MB so far");
});

test("a wait says why and until when", () => {
  const until = new Date(2030, 0, 1, 16, 5).getTime();
  const { title, text } = waitText("closed", until);
  assert.equal(title, "Recording is paused for everyone");
  assert.match(text, /^This page tries again at .*4?:05.*\.$/);
});

test("the totals of everyone", () => {
  const totals = totalsText({ open: true, contributed: 128, working: 1, waiting: 41 });
  assert.deepEqual(totals, [
    "128 replays on this site were recorded by visitors.",
    "1 browser is at work now, and 41 games are waiting.",
  ]);
  assert.equal(totalsText({ open: false }).length, 1);
});

// The rules of the site's texts (docs/interface-guide.md).
test("the texts are short plain sentences", () => {
  for (const { title, text } of Object.values({ ...REFUSED, ...STOPPED }))
    assert.doesNotMatch(title + text, /[;()]|BAR's|enhanced|:/);
});
