import assert from "node:assert/strict";
import { test } from "node:test";
import { pictureOf } from "./room-minimap.mjs";

const THUMBS = "https://data.example/replays/thumbs/";

// A fetch that answers the addresses in `files` (address -> body) and 404 to the rest.
const fetchOnly = (files) => async (url) => {
  const body = files[url];
  return body === undefined
    ? { ok: false, status: 404 }
    : {
        ok: true,
        status: 200,
        blob: async () => body,
        arrayBuffer: async () => new ArrayBuffer(0),
      };
};
const decode = async (blob) => ({ width: 64, height: 32, from: blob });

test("the map's picture is the data host's thumbnail where it has one", async () => {
  const fetchPage = fetchOnly({ [`${THUMBS}hooked-1-1-1.jpg`]: "jpeg" });
  const picture = await pictureOf("Hooked 1.1.1", { thumbs: THUMBS, fetchPage, decode });
  assert.deepEqual([picture.width, picture.height, picture.bitmap.from], [64, 32, "jpeg"]);
});

test("without a thumbnail or a minimap there is no picture (the grid stands in)", async () => {
  const picture = await pictureOf("Hooked 1.1.1", {
    thumbs: THUMBS,
    fetchPage: fetchOnly({}),
    decode,
  });
  assert.equal(picture, null);
});

test("with several folders the picture is the first one's that has it", async () => {
  const PROD = "https://prod.example/replays/thumbs/";
  const fetchPage = fetchOnly({ [`${PROD}hooked-1-1-1.jpg`]: "prod jpeg" });
  const picture = await pictureOf("Hooked 1.1.1", { thumbs: [THUMBS, PROD], fetchPage, decode });
  assert.equal(picture.bitmap.from, "prod jpeg");
});
