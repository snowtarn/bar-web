import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandId } from "../../../renderer/ts/scene/dist/index.js";
import {
  addRequests,
  createFormationLine,
  FORMATION_COMMANDS,
  formationDots,
  lineColour,
} from "./formation-line.mjs";

test("the points drawn go as x z pairs, rounded, in texts that fit a message", () => {
  assert.deepEqual(addRequests([[10.4, 5, 20.6]]), ["formation add 10 21"]);
  const many = addRequests(Array.from({ length: 40 }, (_, i) => [1000 + i, 0, 2000]));
  assert.ok(many.length > 1);
  assert.ok(many.every((text) => text.length <= 256 && text.startsWith("formation add ")));
  assert.equal(many.join(" ").match(/\d+ 2000/g).length, 40);
});

test("the dots spread evenly along the line, from its first point to its last", () => {
  const line = [
    [0, 0, 0],
    [100, 0, 0],
    [100, 0, 100],
  ];
  assert.deepEqual(formationDots(line, 3), [
    [0, 0, 0],
    [100, 0, 0],
    [100, 0, 100],
  ]);
  assert.deepEqual(formationDots(line, 5)[1], [50, 0, 0]);
  assert.deepEqual(formationDots(line, 1), []);
});

test("unloading is drawn as the widget unloads, unit by unit, and in its yellow", () => {
  assert.equal(FORMATION_COMMANDS.get(CommandId.UnloadUnits), 81);
  assert.deepEqual(lineColour(81), [255, 255, 0]);
  assert.deepEqual(lineColour(CommandId.Move), [128, 255, 128]);
  assert.equal(FORMATION_COMMANDS.has(CommandId.Reclaim), false);
});

test("the requests go one at a time, in order, the points drawn meanwhile together", async () => {
  const sent = [];
  let answer = null;
  const request = (text, options) =>
    new Promise((resolve) => {
      sent.push([text, options]);
      answer = resolve;
    });
  const line = createFormationLine(request);
  line.start(10, [0, 0, 0], 32);
  line.add([5, 0, 0], 32);
  line.add([9, 0, 1], 32);
  const ended = line.end([12, 0, 3], 32);
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  const settle = async () => {
    answer();
    await turn();
  };
  await turn();
  assert.deepEqual(sent, [["formation start 10 0 0", 32]]);
  await settle();
  assert.deepEqual(sent.at(-1), ["formation add 5 0 9 1", 32]);
  await settle();
  assert.deepEqual(sent.at(-1), ["formation end 12 3", 32]);
  await settle();
  await ended;
  assert.equal(sent.length, 3);
});
