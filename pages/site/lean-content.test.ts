import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { leanArchive, leanFile, leanImage, MIN_BYTES } from "./lean-content.ts";
import { deflatedEntry, readZip, writeZip } from "./zip-rewrite.ts";

const BIG = Buffer.alloc(MIN_BYTES, 7);
const SMALL = Buffer.from("small");

test("a large image becomes a 1x1 image of its type, other files are kept", () => {
  assert.ok((leanImage("cursors/a.png", BIG.length)?.length ?? Infinity) < 200);
  assert.equal(leanImage("cursors/a.png", SMALL.length), null);
  assert.equal(leanImage("shaders/a.glsl", BIG.length), null);
});

test("files under cont/ are made lean, files elsewhere are not", () => {
  assert.ok(leanFile("cont/images/a.png", BIG).length < 200);
  assert.equal(leanFile("cont/fonts/a.ttf", BIG), BIG);
  assert.equal(leanFile("engine/springsettings.cfg", BIG), BIG);
});

test("a zip survives a rewrite and an archive's large images become small", () => {
  const files = { "a.png": BIG, "b.lua": BIG, "c.png": SMALL };
  const archive = writeZip(
    Object.entries(files).map(([name, bytes]) => deflatedEntry(name, bytes)),
  );
  const lean = readZip(leanArchive(archive));
  assert.deepEqual(
    lean.map((e) => e.name),
    ["a.png", "b.lua", "c.png"],
  );
  const sizes = Object.fromEntries(lean.map((e) => [e.name, e.size]));
  assert.ok((sizes["a.png"] ?? Infinity) < 200);
  assert.equal(sizes["b.lua"], BIG.length);
  assert.equal(sizes["c.png"], SMALL.length);
  const kept = lean.find((e) => e.name === "c.png");
  assert.equal(inflateRawSync(kept?.stored ?? Buffer.alloc(0)).toString(), "small");
});

test("the same archive gives the same bytes", () => {
  const archive = writeZip([deflatedEntry("a.png", BIG)]);
  assert.deepEqual(leanFile("engine/base/x.sdz", archive), leanFile("engine/base/x.sdz", archive));
});
