import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import jpeg from "jpeg-js";
import { buildSmf } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import {
  cardMapOfFiles,
  cardMapOfSmf,
  cardPath,
  drawCard,
  drawSiteCard,
  matchupLines,
  sideNames,
} from "./card.ts";
import { mapThumb, minimapFile } from "./thumbs.ts";

const duel = {
  teams: [["Ann"], ["Bob"]],
  map: "Isle",
  durationS: 1396,
  date: "2026-12-06T19:34:40Z",
};

test("the card's name is the replay's id", () => {
  assert.equal(cardPath("ab12"), "cards/ab12.jpg");
});

test("a card is a 1200 by 630 JPEG under 150 KB", () => {
  const bytes = drawCard(duel, cardMapOfSmf(buildSmf().bytes));
  const image = jpeg.decode(bytes, { useTArray: true });
  assert.deepEqual([image.width, image.height], [1200, 630]);
  assert.ok(bytes.length < 150_000, `${bytes.length} bytes`);
});

test("the site's card is a 1200 by 630 JPEG under 150 KB", () => {
  const text = { name: "Site", lines: ["One", "Two"], footer: "Three" };
  const bytes = drawSiteCard(text, cardMapOfSmf(buildSmf().bytes));
  const image = jpeg.decode(bytes, { useTArray: true });
  assert.deepEqual([image.width, image.height], [1200, 630]);
  assert.ok(bytes.length < 150_000, `${bytes.length} bytes`);
});

test("a card is made the same way twice", () => {
  const map = cardMapOfSmf(buildSmf().bytes);
  assert.deepEqual(drawCard(duel, map), drawCard(duel, map));
});

test("the map picture of the published files is that of the SMF", () => {
  const { bytes } = buildSmf();
  const unpacked = brotliDecompressSync(minimapFile(bytes));
  const fromFiles = cardMapOfFiles(unpacked, mapThumb(bytes));
  const fromSmf = cardMapOfSmf(bytes);
  assert.deepEqual(fromFiles.minimap, fromSmf.minimap);
  assert.equal(fromFiles.width / fromFiles.height, fromSmf.width / fromSmf.height);
});

test("a duel's lines are the two names, a team game's start with its size", () => {
  assert.deepEqual(
    matchupLines(duel.teams).map(([text]) => text),
    ["Ann", "vs", "Bob"],
  );
  const teams = [
    ["a", "b"],
    ["c", "d"],
  ];
  assert.deepEqual(
    matchupLines(teams).map(([text]) => text),
    ["2v2", "a, b", "vs", "c, d"],
  );
});

test("a side shows three names and how many more", () => {
  assert.equal(sideNames(["a", "b", "c", "d", "e"]), "a, b, c +2");
  assert.equal(sideNames(["a", "b"]), "a, b");
});
