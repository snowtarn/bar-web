import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { Selection } from "./selection.ts";

test("a selection knows its units, and forgets them when set again", () => {
  const selection = new Selection(8);
  selection.set([2, 5]);
  assert.deepEqual(
    [0, 2, 5].map((id) => selection.has(id)),
    [false, true, true],
  );
  selection.set([3]);
  assert.deepEqual(
    [2, 3, 5].map((id) => selection.has(id)),
    [false, true, false],
  );
});

test("a selection grows to take an id beyond its room", () => {
  const selection = new Selection(4);
  selection.set([1, 900]);
  assert.deepEqual(
    [1, 900].map((id) => selection.has(id)),
    [true, true],
  );
  assert.deepEqual([selection.idAt(0), selection.idAt(1)], [1, 900]);
});

test("after a restart only units still there as the same definition stay selected", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(
    frameOf(
      900,
      [1, 2, 3].map((id) => ({ id, x: 0, def: 5 })),
    ),
  );
  const selection = new Selection(8);
  selection.set([1, 2, 3]);
  selection.restart(mirror);
  mirror.restart();
  mirror.apply(
    frameOf(300, [
      { id: 1, x: 0, def: 5 },
      { id: 3, x: 0, def: 6 }, // the id of another unit at this time
    ]),
  );
  assert.deepEqual(selection.live(mirror), [1]);
  mirror.apply(
    frameOf(
      301,
      [1, 2, 3].map((id) => ({ id, x: 0, def: 5 })),
    ),
  );
  assert.deepEqual(selection.live(mirror), [1], "dropped, not hidden");
  assert.deepEqual(
    [2, 3].map((id) => selection.has(id)),
    [false, false],
  );
});
