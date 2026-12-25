import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACCEPTED_KEY,
  accepted,
  approximate,
  bytesToDownload,
  noticeCard,
  noticeText,
  remember,
  SKIP_BELOW_BYTES,
} from "./download-notice.mjs";

const MIB = 1024 * 1024;

test("sizes are told roughly", () => {
  assert.equal(approximate(4 * MIB), "10 MB");
  assert.equal(approximate(44 * MIB), "40 MB");
  assert.equal(approximate(331 * MIB), "350 MB");
});

const MB = 1e6;
const LACKING = { engine: 6.4 * MB, content: 140.4 * MB, contentKnown: true, stored: false };

test("the notice names what the device lacks, in total and by parts that add up", () => {
  const { title, text } = noticeText(LACKING);
  assert.equal(title, "This replay downloads about 147 MB");
  assert.match(text, /^About 6 MB for the engine and about 141 MB for its game files and map/);
  assert.equal(noticeText(LACKING, "game").title, "This game downloads about 147 MB");
});

test("the notice leaves out a part that is stored, and says when part is", () => {
  const { text } = noticeText({ ...LACKING, engine: 0, stored: true });
  assert.doesNotMatch(text, /for the engine/);
  assert.match(text, /Part of it is stored on this device already/);
});

test("a typical amount is told as typical, and roughly", () => {
  const { title, text } = noticeText({
    ...LACKING,
    engine: 61 * MIB,
    content: 130 * MIB,
    contentKnown: false,
  });
  assert.equal(title, "This replay downloads about 210 MB");
  assert.match(text, /typically about 150 MB/);
});

test("what is nearly stored is not worth a question", () => {
  assert.ok(bytesToDownload({ engine: 0, content: 8 * MIB }) < SKIP_BELOW_BYTES);
  assert.ok(bytesToDownload(LACKING) > SKIP_BELOW_BYTES);
});

test("the card goes on or to the recorded replays, which a site without a home leaves out", () => {
  const proceed = () => {};
  const card = noticeCard(LACKING, { proceed, home: "http://h/", what: "game" });
  assert.deepEqual(
    card.actions.map((a) => a.label),
    ["Download and play", "Watch recorded replays"],
  );
  const battle = noticeCard(LACKING, { proceed, home: "http://h/", what: "battle" });
  assert.equal(battle.title, "This battle downloads about 147 MB");
  assert.equal(battle.actions[0].label, "Download and watch");
  assert.equal(card.actions[0].run, proceed);
  assert.equal(noticeCard(LACKING, { proceed, home: null }).actions.length, 1);
});

test("an accepted download is remembered, where the browser keeps anything", () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(accepted(storage), false);
  remember(storage);
  assert.equal(kept.get(ACCEPTED_KEY), "1");
  assert.equal(accepted(storage), true);
  assert.equal(accepted(null), false);
  remember(null);
});
