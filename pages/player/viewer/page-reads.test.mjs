import assert from "node:assert/strict";
import { test } from "node:test";
import { serveGameFiles } from "../replay/game-files.mjs";
import { previewName } from "../replay/game-previews.mjs";
import { pageReads } from "./page-reads.mjs";

const viewer = { findAsset: async (path) => `the engine's ${path}` };
const TEXTURE = "unittextures/arm_color.dds";

// The page's reads from a helper with the texture and its preview, each a file of `contents`.
function readsOf(contents) {
  const { port1, port2 } = new MessageChannel();
  const index = new Map([TEXTURE, previewName(TEXTURE)].map((name) => [name, { name }]));
  const missing = Object.assign(new Error("HTTP 404"), { reason: "missing" });
  serveGameFiles(port1, index, async ({ name }) => {
    if (!contents[name]) throw missing;
    return new Blob([contents[name]]);
  });
  const close = () => {
    port1.close();
    port2.close();
  };
  return { ...pageReads(viewer, port2), close };
}

const text = (bytes) => bytes && new TextDecoder().decode(bytes);

test("a texture and its preview are read from the helper, a map's file from the engine", async () => {
  const reads = readsOf({ [TEXTURE]: "whole", [previewName(TEXTURE)]: "small" });
  assert.equal(text(await reads.read(TEXTURE)), "whole");
  assert.equal(text(await reads.preview(TEXTURE)), "small");
  assert.equal(await reads.read("maps/rock.dds"), "the engine's maps/rock.dds");
  reads.close();
});

test("a preview that the host does not have is null, as one of a texture without", async () => {
  const reads = readsOf({ [TEXTURE]: "whole" });
  assert.equal(await reads.preview(TEXTURE), null);
  assert.equal(await reads.preview("unittextures/small.dds"), null);
  reads.close();
});

test("without a helper the engine reads, one file at a time", async () => {
  const { read, preview, atOnce } = pageReads(viewer, null);
  assert.deepEqual([preview, atOnce], [undefined, 1]);
  assert.equal(await read(TEXTURE), `the engine's ${TEXTURE}`);
});
