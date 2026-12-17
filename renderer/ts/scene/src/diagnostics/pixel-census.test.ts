import assert from "node:assert/strict";
import { test } from "node:test";
import {
  census,
  classCentre,
  classExtent,
  colourMatch,
  colourVariety,
  highestMask,
  maskOverlap,
  meanDifference,
  PixelClass,
  teamMaskedColour,
} from "./pixel-census.ts";

// A one-row image of the given RGB bytes, stored RGBA or BGRA.
function row(pixels: readonly (readonly number[])[], bgra = false) {
  const bytes = new Uint8Array(pixels.length * 4 + 8); // padded rows, as GPU readback has
  pixels.forEach(([r, g, b], i) => {
    bytes.set(bgra ? [b, g, r, 255] : [r, g, b, 255], i * 4);
  });
  return { bytes, width: pixels.length, height: 1, bytesPerRow: bytes.length, bgra };
}

// A class-mode frame: [class, team] per pixel.
const classes = (pixels: readonly (readonly [number, number])[], bgra = false) =>
  row(
    pixels.map(([c, t]) => [c, t, 0]),
    bgra,
  );

const { Sky, Terrain, Water, Unit, Marker, Model, Shot, Effect } = PixelClass;

test("counts each class, and unit and marker pixels by team", () => {
  const result = census(
    classes([
      [Sky, 0],
      [Terrain, 0],
      [Water, 0],
      [Unit, 3],
      [Marker, 3],
      [Marker, 7],
    ]),
  );
  assert.deepEqual(
    [result.pixels, result.sky, result.terrain, result.water, result.units, result.markers],
    [6, 1, 1, 1, 1, 2],
  );
  assert.deepEqual(result.unitsByTeam, { 3: 2, 7: 1 });
  assert.deepEqual(result.markersByTeam, { 3: 1, 7: 1 });
});

test("reads BGRA class frames with the channels swapped", () => {
  assert.deepEqual(census(classes([[Unit, 5]], true)).unitsByTeam, { 5: 1 });
});

test("measures how much two frames differ on one class only", () => {
  const frame = classes([
    [Terrain, 0],
    [Sky, 0],
  ]);
  const a = row([
    [100, 100, 100],
    [0, 0, 0],
  ]);
  const b = row([
    [130, 100, 70],
    [255, 255, 255],
  ]);
  assert.equal(meanDifference(frame, a, b, Terrain), 20);
});

test("counts distinct colours at 4 bits per channel", () => {
  const frame = classes([
    [Terrain, 0],
    [Terrain, 0],
    [Terrain, 0],
  ]);
  const colour = row([
    [16, 16, 16],
    [17, 18, 19],
    [200, 16, 16],
  ]);
  assert.equal(colourVariety(frame, colour, Terrain), 2);
});

test("a shaded colour matches its team colour, another hue does not", () => {
  assert.ok(colourMatch([0.5, 0.1, 0.05], [1, 0.2, 0.1]) > 0.999);
  assert.ok(colourMatch([0.1, 0.1, 0.5], [1, 0.2, 0.1]) < 0.5);
});

test("counts model pixels by team, among the unit pixels", () => {
  const result = census(
    classes([
      [Model, 2],
      [Model, 2],
      [Unit, 2],
    ]),
  );
  assert.deepEqual([result.models, result.units], [2, 1]);
  assert.deepEqual(result.modelsByTeam, { 2: 2 });
  assert.deepEqual(result.unitsByTeam, { 2: 3 });
});

test("teamMaskedColour averages a team's model pixels whose mask is high", () => {
  const classFrame = row([
    [Model, 1, 255],
    [Model, 1, 10],
    [Model, 2, 255],
    [Unit, 1, 255],
  ]);
  const colours = row([
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [9, 9, 9],
  ]);
  assert.deepEqual(teamMaskedColour(classFrame, colours, 1), { colour: [1, 0, 0], pixels: 1 });
  assert.deepEqual(teamMaskedColour(classFrame, colours, 3), { colour: null, pixels: 0 });
});

test("teamMaskedColour can count boxes and markers in whole", () => {
  const classFrame = row([
    [Model, 1, 255],
    [Unit, 1, 0],
  ]);
  const colours = row([
    [255, 0, 0],
    [0, 0, 255],
  ]);
  const seen = teamMaskedColour(classFrame, colours, 1, [Unit]);
  assert.deepEqual(seen, { colour: [0.5, 0, 0.5], pixels: 2 });
});

test("highestMask finds a team's strongest team colour mask", () => {
  const classFrame = row([
    [Model, 1, 190],
    [Model, 1, 60],
    [Model, 2, 250],
  ]);
  assert.equal(highestMask(classFrame, 1), 190);
  assert.equal(highestMask(classFrame, 3), 0);
});

// A class-mode frame of model pixels: the team colour mask per pixel, or null for sky.
const models = (masks: readonly (number | null)[]) =>
  row(masks.map((m) => (m === null ? [Sky, 0, 0] : [Model, 1, m])));

test("model pixels of a mask range overlap fully between equal frames", () => {
  const frame = models([255, 255, 0, null]);
  assert.deepEqual(maskOverlap(frame, frame, 128, 255), { overlap: 1, a: 2, b: 2 });
});

test("the overlap of a mask range is its shared pixels over those in either frame", () => {
  const a = models([255, 0, 0, null]);
  const b = models([255, null, 0, 0]);
  assert.deepEqual(maskOverlap(a, b, 0, 127), { overlap: 1 / 3, a: 2, b: 2 });
  assert.deepEqual(maskOverlap(a, b, 128, 255), { overlap: 1, a: 1, b: 1 });
});

test("pixels a moved part covers in either frame are left out", () => {
  const a = models([255, 0, 255, null]);
  const b = models([255, 255, 0, null]);
  assert.deepEqual(maskOverlap(a, b, 128, 255, [0, 127]), { overlap: 1, a: 1, b: 1 });
});

test("counts shot and effect pixels apart from units", () => {
  const result = census(
    classes([
      [Shot, 0],
      [Effect, 0],
      [Effect, 0],
      [Unit, 1],
    ]),
  );
  assert.deepEqual([result.shots, result.effects, result.units, result.other], [1, 2, 1, 0]);
});

test("finds the centre of a class's pixels", () => {
  const image = classes([
    [Sky, 0],
    [Shot, 0],
    [Sky, 0],
    [Shot, 0],
  ]);
  assert.deepEqual(classCentre(image, Shot), { pixels: 2, x: 2, y: 0 });
  assert.equal(classCentre(image, Effect).pixels, 0);
});

test("finds the extent of a class's pixels, also inside a region", () => {
  const image = classes([
    [Sky, 0],
    [Shot, 0],
    [Sky, 0],
    [Shot, 0],
  ]);
  assert.deepEqual(classExtent(image, Shot), {
    pixels: 2,
    x: 2,
    y: 0,
    minX: 1,
    maxX: 3,
    minY: 0,
    maxY: 0,
  });
  assert.equal(classExtent(image, Shot, [2, 0, 4, 1]).pixels, 1);
  assert.equal(classExtent(image, Effect).pixels, 0);
});

test("counts health bar and feature pixels", () => {
  const result = census(
    classes([
      [PixelClass.Bar, 0],
      [PixelClass.Feature, 2],
      [PixelClass.Feature, 2],
    ]),
  );
  assert.deepEqual([result.bars, result.features, result.other], [1, 2, 0]);
});

test("counts icons as the units they stand for, and nano streams apart", () => {
  const result = census(
    classes([
      [PixelClass.Icon, 3],
      [PixelClass.Icon, 3],
      [PixelClass.Build, 1],
    ]),
  );
  assert.deepEqual([result.icons, result.builds, result.other], [2, 1, 0]);
  assert.deepEqual([result.unitsByTeam, result.markersByTeam], [{ 3: 2 }, { 3: 2 }]);
});
