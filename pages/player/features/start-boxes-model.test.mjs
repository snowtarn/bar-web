import assert from "node:assert/strict";
import { test } from "node:test";
import { ShapeKind } from "../../../renderer/ts/scene/dist/index.js";
import { readStartAnswer, seenStarts, startShapes } from "./start-boxes-model.mjs";

const answer = {
  boxes: [{ allyTeam: 1, xmin: 100, zmin: 200, xmax: 500, zmax: 1000 }],
  starts: [{ team: 3, allyTeam: 1, x: 300, z: 600, color: [1, 0, 0] }],
};

test("a box is drawn from its middle with half its sides, in its team's colour", () => {
  const [box] = startShapes(answer);
  assert.equal(box?.kind, ShapeKind.Box);
  assert.deepEqual([box?.x, box?.z, box?.rx, box?.rz], [300, 600, 200, 400]);
  assert.deepEqual(box?.outline.slice(0, 3), [1, 0, 0]);
});

test("a box of a team without a start is white", () => {
  const [box] = startShapes({ ...answer, starts: [] });
  assert.deepEqual(box?.outline.slice(0, 3), [1, 1, 1]);
});

test("each start position is a dot in its team's colour, above the boxes", () => {
  const shapes = startShapes(answer);
  assert.equal(shapes.length, 2);
  assert.equal(shapes[1]?.kind, ShapeKind.Disc);
  assert.deepEqual([shapes[1]?.x, shapes[1]?.z], [300, 600]);
});

test("an empty list that came as an object, or no answer, reads as empty", () => {
  const empty = {
    boxes: [],
    starts: [],
    placing: false,
    ready: false,
    team: null,
    allyTeam: null,
    draft: null,
  };
  assert.deepEqual(readStartAnswer({ boxes: {}, starts: [] }), empty);
  assert.deepEqual(readStartAnswer(null), empty);
});

test("a box carries its own colour, which a team without a start has too", () => {
  const [box] = startShapes({
    ...answer,
    starts: [],
    boxes: [{ ...answer.boxes[0], color: [0, 1, 0] }],
  });
  assert.deepEqual(box?.outline.slice(0, 3), [0, 1, 0]);
});

test("while placing, the player's own box is drawn stronger than the others", () => {
  const boxes = [
    { allyTeam: 0, xmin: 0, zmin: 0, xmax: 10, zmax: 10 },
    { allyTeam: 1, xmin: 90, zmin: 0, xmax: 100, zmax: 10 },
  ];
  const [own, other] = startShapes({ boxes, starts: [], placing: true, allyTeam: 0 });
  assert.ok((own?.fill[3] ?? 0) > (other?.fill[3] ?? 1));
  assert.ok((own?.width ?? 0) > (other?.width ?? 1));
});

test("without placing, every box is drawn alike", () => {
  const boxes = [
    { allyTeam: 0, xmin: 0, zmin: 0, xmax: 10, zmax: 10 },
    { allyTeam: 1, xmin: 90, zmin: 0, xmax: 100, zmax: 10 },
  ];
  const [a, b] = startShapes({ boxes, starts: [], placing: false, allyTeam: 0 });
  assert.deepEqual(a?.fill, b?.fill);
});

test("a polygon box is dots along its outline", () => {
  const triangle = {
    allyTeam: 0,
    xmin: 0,
    zmin: 0,
    xmax: 240,
    zmax: 240,
    outline: [
      [0, 0],
      [240, 0],
      [0, 240],
    ],
  };
  const shapes = startShapes({ ...answer, boxes: [triangle], starts: [] });
  assert.ok(shapes.length > 3);
  assert.ok(shapes.every((s) => s.kind === ShapeKind.Disc));
  assert.deepEqual([shapes[0].x, shapes[0].z], [0, 0]);
});

test("a side's view has the starts of its own side, and every box", () => {
  assert.equal(seenStarts(answer, 1).starts.length, 1);
  assert.equal(seenStarts(answer, 0).starts.length, 0);
  assert.equal(seenStarts(answer, 0).boxes.length, 1);
  assert.equal(seenStarts(answer, -1).starts.length, 1);
});
