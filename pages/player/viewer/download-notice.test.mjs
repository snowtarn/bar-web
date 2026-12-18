import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACCEPTED_KEY,
  accepted,
  approximate,
  bytesToDownload,
  noticeCard,
  noticeText,
  programBytesOf,
  remember,
  SKIP_BELOW_BYTES,
} from "./download-notice.mjs";

const MIB = 1024 * 1024;

test("the program's size is asked of the server by the script's name", async () => {
  let asked;
  const fetchFn = async (url) => {
    asked = String(url);
    return { headers: new Headers({ "content-length": "2048" }) };
  };
  const bytes = await programBytesOf({ engine: "/build/spring.js" }, "http://h/m.json", fetchFn);
  assert.equal([bytes, asked].join(" "), "2048 http://h/build/spring.wasm");
  assert.equal(
    await programBytesOf({ engine: "/x.js" }, "http://h/", async () => ({
      headers: new Headers(),
    })),
    0,
  );
});

test("a manifest's own program address is asked, as a built site's is on a data host", async () => {
  let asked;
  const fetchFn = async (url) => {
    asked = String(url);
    return { headers: new Headers({ "content-length": "4096" }) };
  };
  const manifest = { engine: "spring.js", wasm: "https://data.example/e/spring.wasm.br" };
  const bytes = await programBytesOf(manifest, "http://h/engine/m.json", fetchFn);
  assert.equal([bytes, asked].join(" "), "4096 https://data.example/e/spring.wasm.br");
});

test("sizes are told roughly", () => {
  assert.equal(approximate(4 * MIB), "10 MB");
  assert.equal(approximate(44 * MIB), "40 MB");
  assert.equal(approximate(331 * MIB), "350 MB");
});

const LACKING = { engine: 61 * MIB, content: 130 * MIB, contentKnown: true, stored: false };

test("the notice names what the device lacks, in total and by part", () => {
  const { title, text } = noticeText(LACKING);
  assert.equal(title, "This replay downloads about 210 MB");
  assert.match(text, /^About 60 MB for the engine and about 150 MB for its game files and map/);
  assert.equal(noticeText(LACKING, "game").title, "This game downloads about 210 MB");
});

test("a small engine part and the total still add up", () => {
  const { title, text } = noticeText({ ...LACKING, engine: 3 * MIB, content: 41 * MIB });
  assert.equal(title, "This replay downloads about 50 MB");
  assert.match(text, /^About 10 MB for the engine and about 40 MB/);
});

test("the notice leaves out a part that is stored, and says when part is", () => {
  const { text } = noticeText({ ...LACKING, engine: 0, stored: true });
  assert.doesNotMatch(text, /for the engine/);
  assert.match(text, /Part of it is stored on this device already/);
});

test("a typical amount is told as typical", () => {
  assert.match(noticeText({ ...LACKING, contentKnown: false }).text, /typically about 150 MB/);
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
  assert.equal(battle.title, "This battle downloads about 210 MB");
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
