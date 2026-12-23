import assert from "node:assert/strict";
import { test } from "node:test";
import { groundFailure } from "./map-texture.mjs";

test("a ground that failed is said in the console and in the result", () => {
  const said = [];
  const result = groundFailure(new Error("WebGL2 cannot take bc7-rgba-unorm here"), (t) =>
    said.push(t),
  );
  assert.deepEqual(result, {
    error: "Error: WebGL2 cannot take bc7-rgba-unorm here",
    noConnection: false,
  });
  assert.match(said[0], /ground textures were not loaded: Error: WebGL2 cannot take bc7/);
});
