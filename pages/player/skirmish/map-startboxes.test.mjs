import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrangementOf,
  boundsOf,
  capacityText,
  MAP_BOXES,
  mostPlayers,
  outlineOf,
  startBoxesModoption,
  startRectEntries,
  takesTeams,
} from "./map-startboxes.mjs";
import { MAPS } from "./maps.mjs";
import { MAX_TEAM } from "./teams.mjs";

test("every map on the setup card has a box for each of the two teams", () => {
  for (const { name } of MAPS) assert.equal(arrangementOf(name, 2)?.boxes.length, 2, name);
});

test("each arrangement has a box for each of its teams, and no more teams than the card offers", () => {
  for (const [name, arrangements] of Object.entries(MAP_BOXES))
    for (const [teams, { boxes, perBox }] of Object.entries(arrangements)) {
      assert.equal(boxes.length, Number(teams), name);
      assert.ok(Number(teams) <= MAX_TEAM + 1 && perBox >= 1, name);
    }
});

test("every map in the start box table is on the setup card", () => {
  const names = new Set(MAPS.map((m) => m.name));
  for (const name of Object.keys(MAP_BOXES)) assert.ok(names.has(name), name);
});

const apart = (a, b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];

// Whether [x, z] is strictly inside the outline (ray casting).
function inside([x, z], outline) {
  let odd = false;
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  });
  return odd;
}

// Whether two boxes do not overlap: rectangles apart, or no corner of either inside the other.
const boxesApart = (a, b) =>
  Array.isArray(a) && Array.isArray(b)
    ? apart(a, b)
    : !outlineOf(a).some((p) => inside(p, outlineOf(b))) &&
      !outlineOf(b).some((p) => inside(p, outlineOf(a)));

test("the boxes lie inside the map and apart", () => {
  for (const [name, arrangements] of Object.entries(MAP_BOXES)) {
    for (const { boxes } of Object.values(arrangements)) {
      for (const [x1, z1, x2, z2] of boxes.map(boundsOf))
        assert.ok(x1 >= 0 && z1 >= 0 && x2 <= 200 && z2 <= 200 && x1 < x2 && z1 < z2, name);
      boxes.forEach((a, i) => {
        for (const b of boxes.slice(i + 1)) assert.ok(boxesApart(a, b), name);
      });
    }
  }
});

const TRIANGLE = {
  poly: [
    [0, 0],
    [100, 0, 0.5],
    [0, 50],
  ],
};

test("a polygon box gives the engine its bounding rectangle", () => {
  assert.deepEqual(boundsOf(TRIANGLE), [0, 0, 100, 50]);
  assert.deepEqual(startRectEntries(TRIANGLE), [
    "startrectleft=0",
    "startrecttop=0",
    "startrectright=0.5",
    "startrectbottom=0.25",
  ]);
});

test("a polygon box goes to the game whole, with its corners' strengths", () => {
  const set = JSON.parse(atob(startBoxesModoption({ boxes: [TRIANGLE], perBox: 8 })));
  assert.deepEqual(set["1"].startboxes[0].poly, [
    { x: 0, y: 0 },
    { x: 100, y: 0, strength: 0.5 },
    { x: 0, y: 50 },
  ]);
});

test("a box's outline is a polygon's corners, or a rectangle's four", () => {
  assert.deepEqual(outlineOf(TRIANGLE), [
    [0, 0],
    [100, 0],
    [0, 50],
  ]);
  assert.deepEqual(outlineOf([0, 0, 10, 20]), [
    [0, 0],
    [10, 0],
    [10, 20],
    [0, 20],
  ]);
});

test("a map the table lacks has no boxes", () => {
  assert.equal(arrangementOf("Unknown", 2), null);
  assert.equal(takesTeams("Unknown", [1, 1, 1]), true);
});

test("a box's script entries are its corners as fractions of the map", () => {
  assert.deepEqual(startRectEntries([0, 100, 50, 200]), [
    "startrectleft=0",
    "startrecttop=0.5",
    "startrectright=0.25",
    "startrectbottom=1",
  ]);
});

test("the modoption is the arrangement for as many teams as there are boxes", () => {
  const set = JSON.parse(
    atob(
      startBoxesModoption({
        boxes: [
          [0, 0, 40, 200],
          [160, 0, 200, 200],
        ],
        perBox: 2,
      }),
    ),
  );
  assert.deepEqual(Object.keys(set), ["2"]);
  assert.equal(set["2"].startboxes.length, 2);
  assert.equal(set["2"].maxPlayersPerStartbox, 2);
  assert.doesNotMatch(startBoxesModoption({ boxes: [[0, 0, 40, 200]], perBox: 1 }), /[;\s{}]/);
});

test("a map takes the teams its arrangements have room for", () => {
  assert.equal(takesTeams("Pinewood_Derby_V1", [2, 2]), true);
  assert.equal(takesTeams("Pinewood_Derby_V1", [3, 1]), false);
  assert.equal(takesTeams("Pinewood_Derby_V1", [1, 1, 1]), false);
  assert.equal(takesTeams("Avalanche 3.4", [2, 1]), false);
  assert.equal(takesTeams("Comet Catcher Remake 1.8", [4, 4]), true);
  assert.equal(takesTeams("Comet Catcher Remake 1.8", [1, 1, 1, 1]), true);
  assert.equal(takesTeams("Comet Catcher Remake 1.8", [1, 1, 1]), false);
});

test("what a map takes is told in words", () => {
  assert.equal(capacityText("Avalanche 3.4"), "2 teams of 1");
  assert.equal(
    capacityText("Comet Catcher Remake 1.8"),
    "2 teams of up to 4 players, or 4 teams of 1",
  );
});

test("a map's tile says the most it takes: two sides, more teams, or a free for all", () => {
  assert.equal(mostPlayers("Pinewood_Derby_V1"), "2v2");
  for (const map of MAPS) {
    const most = mostPlayers(map.name);
    if (map.name in MAP_BOXES)
      assert.match(most, /^\d+v\d+$|^\d+ teams of \d+$|^\d+-way free for all$/);
    else assert.equal(most, null);
  }
});
