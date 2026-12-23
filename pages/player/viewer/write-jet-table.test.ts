import assert from "node:assert/strict";
import { test } from "node:test";
import { jetOf, jetsOf, tableModule } from "./write-jet-table.ts";

const effect = (piece: string, width = 6, length = 45) => ({
  piece,
  width,
  length,
  color: [0.7, 0.4, 0.1] as [number, number, number],
});

test("a flame has the size the widget's code and shader give it", () => {
  // width 6 -> floor(5.52) = 5, times 1.44; length 45 -> 36, times 1.386
  assert.deepEqual(jetOf(effect("thrust")), ["thrust", 7.2, 49.9, 0.7, 0.4, 0.1]);
});

test("a piece named twice burns once, as named last", () => {
  const jets = jetsOf([effect("thrust", 6), effect("jet"), effect("thrust", 12)]);
  assert.deepEqual(
    jets.map(([piece, halfWidth]) => [piece, halfWidth]),
    [
      ["thrust", 15.84],
      ["jet", 7.2],
    ],
  );
});

test("the module names the commit and has one line a unit", () => {
  const text = tableModule([["armfig", [["thrust", 7.2, 49.9, 0.7, 0.4, 0.1]]]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}armfig: \[\["thrust",7.2,49.9,0.7,0.4,0.1\]\],$/m);
});
