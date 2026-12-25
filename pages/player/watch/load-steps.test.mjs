import assert from "node:assert/strict";
import { test } from "node:test";
import { advice, headingOfDetails, mapOfFileName, watchLoading } from "./load-steps.mjs";

// A loading screen that keeps what it was given (ui/load-screen.mjs's).
function fakeScreen() {
  const screen = { snapshot: null, heading: null, removed: false };
  return {
    screen,
    update: (snapshot) => {
      screen.snapshot = snapshot;
    },
    heading: (heading) => {
      screen.heading = heading;
    },
    remove: () => {
      screen.removed = true;
    },
  };
}

const quiet = { log: () => {} };
const labels = (snapshot) => snapshot.stages.map((s) => `${s.label}:${s.state}`).join(" ");

test("each step is named while it runs, on the watch page's stages", () => {
  const fake = fakeScreen();
  const loading = watchLoading(fake, quiet);
  loading.step("recording");
  assert.equal(fake.screen.snapshot.step, "Opening the recording");
  loading.step("map");
  assert.equal(fake.screen.snapshot.step, "Loading the map");
  assert.equal(
    labels(fake.screen.snapshot),
    "Fetching:done Preparing:done Map:active Starting:waiting",
  );
  loading.done();
  assert.ok(fake.screen.removed);
});

test("a failure leaves the screen to the problem card and is marked as shown", () => {
  const fake = fakeScreen();
  const lines = [];
  const loading = watchLoading(fake, { log: (line) => lines.push(line) });
  loading.step("recording");
  const error = loading.fail("recording", new Error("manifest.json: HTTP 404"), "/r/manifest.json");
  assert.equal(error.shown, true);
  assert.ok(fake.screen.removed);
  assert.ok(
    lines.some((line) => /ERROR while Opening the recording, file \/r\/manifest.json/.test(line)),
  );
});

test("the heading has the map from the file name and the players by side", () => {
  const fileName = "2026-12-16_04-40-54-941_Cirolata 1.03_2026.09.03.sdfz";
  const players = [
    { name: "Bo", allyTeam: 1 },
    { name: "Amy", allyTeam: 0 },
    { name: "Cy", allyTeam: 1 },
  ];
  assert.deepEqual(headingOfDetails({ fileName, players }), {
    title: "Cirolata 1.03",
    subtitle: "1 against 2",
    lines: ["Amy", "Bo, Cy"],
  });
});

test("a map with underscores is kept whole; a file named otherwise has no map", () => {
  assert.equal(
    mapOfFileName("2026-01-02_03-04-05-678_Red_Rock_Desert v2_105.1.sdfz"),
    "Red_Rock_Desert v2",
  );
  assert.equal(mapOfFileName("my-game.sdfz"), null);
  assert.equal(headingOfDetails({}).title, "Replay");
});

test("advice for every step, and a default", () => {
  assert.match(advice("renderer", new Error("no adapter")), /^no adapter\. This browser/);
  assert.match(advice("other", "x"), /^x\. Reload/);
  const fromWorker = new Error("Error: manifest.json: HTTP 404\n    at fetch (worker.js:1:2)");
  assert.equal(advice("frame", fromWorker).split(". ")[0], "manifest.json: HTTP 404");
});

test("each step's time is told, the running one's too", () => {
  let now = 0;
  const loading = watchLoading(fakeScreen(), { ...quiet, clock: () => now });
  loading.step("renderer");
  now = 300;
  loading.step("frame");
  now = 800;
  assert.deepEqual(loading.spent(), { renderer: 300, frame: 500 });
  loading.done();
});
