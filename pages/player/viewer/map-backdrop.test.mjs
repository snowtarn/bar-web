import assert from "node:assert/strict";
import { test } from "node:test";
import { backdropAddress, firstFound, thumbAddress } from "./map-backdrop.mjs";

const INDEX = "https://data.example/replays/engine.json";
const ORIGINS = ["https://data.example"];

test("the thumbnail is found relative to the index", () => {
  assert.equal(
    thumbAddress("thumbs/isidis.jpg", INDEX, ORIGINS),
    "https://data.example/replays/thumbs/isidis.jpg",
  );
});

test("an entry without a thumbnail has no backdrop", () => {
  assert.equal(thumbAddress(undefined, INDEX, ORIGINS), null);
});

test("a thumbnail on another origin is refused", () => {
  assert.equal(thumbAddress("https://elsewhere.example/a.jpg", INDEX, ORIGINS), null);
});

test("a battle watched live shows its map's picture from the data host, by the map's name", () => {
  const live = {
    handover: { battle: { map: "Supreme Isthmus v2.1", game: "BAR" } },
    thumbs: "https://data.example/thumbs/",
  };
  assert.deepEqual(backdropAddress(live), ["https://data.example/thumbs/supreme-isthmus-v2-1.jpg"]);
  assert.equal(backdropAddress({ ...live, thumbs: undefined }), null);
  assert.equal(
    backdropAddress({ info: {}, index: "https://site.example/i.json", origins: [] }),
    null,
  );
});

test("the picture comes from the first address that has it", async () => {
  const fetchFn = async (address) =>
    address.includes("prod")
      ? { ok: true, blob: async () => "picture" }
      : { ok: false, status: 404 };
  assert.equal(await firstFound(["https://dev/a.jpg", "https://prod/a.jpg"], fetchFn), "picture");
  await assert.rejects(firstFound(["https://dev/a.jpg"], fetchFn), /404/);
});
