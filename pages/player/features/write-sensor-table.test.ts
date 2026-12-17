import assert from "node:assert/strict";
import { test } from "node:test";
import { sensorEntries, tableModule } from "./write-sensor-table.ts";

const unit = (fields: string) => `return {\n\tx = {\n${fields}\t},\n}\n`;

test("units with sensors are listed by name, those without are left out", () => {
  const entries = sensorEntries([
    { name: "b", text: unit("\t\tradardistance = 2100,\n\t\tsightdistance = 680,\n") },
    { name: "a", text: unit("\t\tsightdistance = 400,\n") },
    { name: "c", text: unit("\t\tbuildtime = 10,\n") },
  ]);
  assert.deepEqual(entries, [
    ["a", { los: 400 }],
    ["b", { radar: 2100, los: 680 }],
  ]);
});

test("the module names the commit and has one line a unit", () => {
  const text = tableModule([["a", { los: 400 }]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}a: \{ los: 400 \},$/m);
});
