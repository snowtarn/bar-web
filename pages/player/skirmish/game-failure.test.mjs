import assert from "node:assert/strict";
import { test } from "node:test";
import { PageProblem } from "../ui/page-problem.mjs";
import { gameFailure, triesWasm32, wasm32Address } from "./game-failure.mjs";

test("a failure before the first picture stays an error: the loading screen tells it", () => {
  const error = gameFailure({ error: "Failed to fetch", firstPictureMs: null });
  assert.ok(!(error instanceof PageProblem));
  assert.equal(error.message, "Failed to fetch");
});

test("during the game, running out of memory has its own card, any other stop the general one", () => {
  const during = (error) => gameFailure({ error, firstPictureMs: 2000 }).kind;
  assert.equal(
    during("RangeError: WebAssembly.Memory(): could not allocate memory"),
    "outOfMemory",
  );
  assert.equal(during("Aborted(OOM)"), "outOfMemory");
  assert.equal(during("engine exited with code 1"), "gameStopped");
});

const OOM = "RangeError: WebAssembly.instantiate(): Out of memory: Cannot allocate Wasm memory";
const LIFTOFF = "this browser reads 0 instead of 0.75 (V8 Liftoff bug); it would desync";
const atStart = (error) => ({ error, firstPictureMs: null });

test("wasm64 that cannot start for memory or the Liftoff bug is tried again on wasm32", () => {
  assert.ok(triesWasm32(atStart(OOM), "wasm64", null));
  assert.ok(triesWasm32(atStart(LIFTOFF), "wasm64", null));
});

test("no second try on wasm32 for other failures, later ones, or an arch the address asked for", () => {
  assert.ok(!triesWasm32(atStart("Failed to fetch"), "wasm64", null));
  assert.ok(!triesWasm32({ error: OOM, firstPictureMs: 2000 }, "wasm64", null));
  assert.ok(!triesWasm32(atStart(OOM), "wasm32", null));
  assert.ok(!triesWasm32(atStart(OOM), "wasm64", "wasm64"));
  assert.ok(!triesWasm32({ firstPictureMs: null }, "wasm64", null));
});

test("the wasm32 address keeps the rest of the page's address", () => {
  assert.equal(
    wasm32Address("https://s.example/play?start=1"),
    "https://s.example/play?start=1&wasm=32",
  );
});
