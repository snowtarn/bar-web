import assert from "node:assert/strict";
import { test } from "node:test";
import { PageProblem } from "../ui/page-problem.mjs";
import { gameFailure } from "./game-failure.mjs";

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
