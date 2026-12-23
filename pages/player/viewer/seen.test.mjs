import assert from "node:assert/strict";
import { test } from "node:test";
import { Seen } from "../../../renderer/ts/scene/dist/index.js";
import { knowsUnit, seesUnit } from "./seen.mjs";

const viewerWhere = (mode) => ({ units: { team: () => 1 }, sight: { seen: () => mode } });

test("a unit in sight is seen, a ghost only known, a radar contact or a hidden one neither", () => {
  const answers = (mode) => [seesUnit(viewerWhere(mode), 3), knowsUnit(viewerWhere(mode), 3)];
  assert.deepEqual(answers(Seen.Visible), [true, true]);
  assert.deepEqual(answers(Seen.Ghost), [false, true]);
  assert.deepEqual(answers(Seen.Radar), [false, false]);
  assert.deepEqual(answers(Seen.Hidden), [false, false]);
});
