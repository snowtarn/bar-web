import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeToggles } from "./toggles.ts";

const acted = (before: unknown, once: unknown, back: unknown) => ({ before, once, back });

test("a control passes when one action changes the state and a second gives it back", () => {
  assert.deepEqual(
    judgeToggles({
      view: acted(-1, 0, -1),
      stuck: acted(-1, -1, -1),
      oneWay: acted(1, 4, 4),
      camera: "no camera of this player",
    }),
    { view: true, stuck: false, oneWay: false, camera: "no camera of this player" },
  );
});
