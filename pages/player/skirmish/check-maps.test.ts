import assert from "node:assert/strict";
import { test } from "node:test";
import { listFiles, missingFiles, scenarioFiles } from "./check-maps.ts";
import { MAPS } from "./maps.mjs";

const DATA = "https://data.example/";

test("each listed map is asked for by its archive and its picture", () => {
  const files = listFiles(DATA).map((file) => file.url);
  assert.equal(files.length, 2 * MAPS.length);
  assert.ok(files.includes("https://data.example/content/maps/hooked_1.1.1.sd7"));
  assert.ok(files.includes("https://data.example/replays/thumbs/hooked-1-1-1.jpg"));
});

test("a scenario's map is asked for by the archive the content store names it", () => {
  const files = scenarioFiles(DATA, { "004": { mapfilename: "TMA20X 1.8" } });
  assert.deepEqual(files, [
    { what: "scenario 004: TMA20X 1.8", url: "https://data.example/content/maps/tma20x_1.8.sd7" },
  ]);
});

test("the missing files are those the host does not answer", async () => {
  const files = [
    { what: "a", url: "https://data.example/a" },
    { what: "b", url: "https://data.example/b" },
  ];
  const missing = await missingFiles(files, async (url) => url.endsWith("/a"));
  assert.deepEqual(missing, [files[1]]);
});
