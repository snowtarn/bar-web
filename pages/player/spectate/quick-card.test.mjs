import assert from "node:assert/strict";
import { test } from "node:test";
import { cardTexts } from "./quick-card.mjs";

test("the card's texts: idle, looking and about to start", () => {
  assert.equal(cardTexts({ phase: "idle" }).action, "Find a game");
  assert.equal(cardTexts({ phase: "looking", waited: 83 }).count, "1:23");
  const starting = cardTexts({ phase: "starting", other: "amy", startsIn: 4 });
  assert.deepEqual([starting.line, starting.count], ["Against amy", "Starting in 4"]);
});
