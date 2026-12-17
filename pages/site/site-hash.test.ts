import assert from "node:assert/strict";
import { test } from "node:test";
import { contentHash, hashedPath, isHashed } from "./site-hash.ts";

test("a content hash is eight base32 characters and follows the content", () => {
  assert.match(contentHash("a"), /^[A-Z2-7]{8}$/);
  assert.equal(contentHash("a"), contentHash(new TextEncoder().encode("a")));
  assert.notEqual(contentHash("a"), contentHash("b"));
});

test("the hash goes before the extension", () => {
  const hash = contentHash("body");
  assert.equal(hashedPath("pages/ui/ui.css", "body"), `pages/ui/ui-${hash}.css`);
  assert.equal(
    hashedPath("pages/player/watch/watch-2.mjs", "body"),
    `pages/player/watch/watch-2-${hash}.mjs`,
  );
});

test("hashed names are told from others", () => {
  assert.ok(isHashed("pages/player/watch/watch-2-NMT6AQJI.mjs"));
  assert.ok(isHashed("pages/chunks/chunk-JVFZHMXW.mjs"));
  assert.ok(!isHashed("pages/player/watch/watch.mjs"));
  assert.ok(!isHashed("pages/player/watch/index.html"));
  assert.ok(!isHashed("site.json"));
});

test("an engine build's files are hashed by their folder, except the site's manifest", () => {
  assert.ok(isHashed("engine/2026.09.03-i12-5ba140abd2b1/spring-headless.js"));
  assert.ok(isHashed("engine/2026.09.03-i18-1fed30a60694/wasm32/spring-headless.js"));
  assert.ok(!isHashed("engine/2026.09.03-i12-5ba140abd2b1/manifest.json"));
});

test("an engine folder named with its script's policy too is hashed the same", () => {
  assert.ok(isHashed("engine/2026.09.03-i12-5ba140abd2b1-ABCDEFGH/spring-headless.js"));
  assert.ok(isHashed("engine/2026.09.03-i12-5ba140abd2b1-ABCDEFGH/wasm32/spring-headless.js"));
  assert.ok(!isHashed("engine/2026.09.03-i12-5ba140abd2b1-ABCDEFGH/manifest.json"));
  assert.ok(!isHashed("engine/2026.09.03-i12-5ba140abd2b1-abcdefgh/spring-headless.js"));
});
