import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoomWarmer } from "./room-warmer.mjs";

const SITE = {
  engine: { versions: [{ version: "2026.09.03", manifest: "/engine/e1/manifest.json" }] },
  data: "https://data.example/",
};

test("a room's warm-up: the site's engine, the battle, the stores' addresses without a slash", () => {
  const posted = [];
  const makeWorker = () => ({ postMessage: (m) => posted.push(m), terminate() {} });
  const warming = createRoomWarmer(SITE, { here: "https://site.example/room", makeWorker });
  warming.warm(
    { game: "Beyond All Reason test-1", map: "Hooked 1.1.1" },
    { content: "https://live.example/content/", fallbacks: ["https://data.example/content/"] },
  );
  const [request] = posted;
  assert.equal(request.warm, true);
  assert.equal(request.manifest, "https://site.example/engine/e1/manifest.json");
  assert.deepEqual(request.handover.battle, {
    game: "Beyond All Reason test-1",
    map: "Hooked 1.1.1",
  });
  assert.equal(request.source.base, "https://live.example/content");
  assert.deepEqual(request.source.fallbacks, ["https://data.example/content"]);
  assert.ok(request.origins.includes("https://site.example"));
});
