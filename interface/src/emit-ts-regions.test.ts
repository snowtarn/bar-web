import assert from "node:assert/strict";
import { test } from "node:test";
import { emitTsRegions } from "./emit-ts-regions.ts";
import { layOut } from "./layout.ts";
import { blockSample } from "./tests/definitions.ts";

test("each region has its sizes, dimensions by name and constants as numbers", () => {
  const text = emitTsRegions(blockSample(), layOut(blockSample())).join("\n");
  assert.match(
    text,
    /name: "table",\n {4}head: 16,\n {4}element: 8,\n {4}count: \["items"\],\n {4}packed: false,/,
  );
  assert.match(
    text,
    /name: "ring",\n {4}head: 0,\n {4}element: 1,\n {4}count: \[3\],\n {4}copies: 2,\n {4}packed: true,/,
  );
});
