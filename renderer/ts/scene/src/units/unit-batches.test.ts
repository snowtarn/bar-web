import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { Flags } from "../reader/layout.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { DEFAULT_ICON_RULE } from "./icon-rule.ts";
import { Bar, UnitBars } from "./unit-bars.ts";
import {
  BAR_FLOATS,
  DefShapes,
  drawHeight,
  frustumPlanes,
  ICON_FLOATS,
  INSTANCE_FLOATS,
  insideFrustum,
  type LodView,
  UNCUT,
  UnitBatches,
  type UnitSource,
} from "./unit-batches.ts";
import { FULL_VIEW, Seen, type Visibility } from "./unit-visibility.ts";
import { teamAndWear, teamWearAndUnit, wearRule } from "./unit-wear.ts";

interface Unit {
  def: number;
  z: number; // the camera looks from the origin along -z
  x?: number;
  team?: number;
  flags?: number;
  health?: number;
  built?: number;
  turn?: number[]; // the orientation quaternion x y z w
}

function source(units: Unit[]): UnitSource {
  return {
    count: units.length,
    ids: Uint32Array.from(units.map((_, i) => i)),
    team: Uint8Array.from(units.map((u) => u.team ?? 0)),
    def: Uint16Array.from(units.map((u) => u.def)),
    flags: Uint8Array.from(units.map((u) => u.flags ?? 0)),
    health: Float32Array.from(units.map((u) => u.health ?? 1)),
    built: Float32Array.from(units.map((u) => u.built ?? 1)),
    interpolate(id, _alpha, out, at) {
      out.set(
        [units[id]?.x ?? 0, 0, units[id]?.z ?? 0, ...(units[id]?.turn ?? [0, 0.25, 0, 0.75])],
        at,
      );
    },
  };
}

// 90 degrees, 200 pixels high: 100 pixels per world unit at distance 1; markers of 10 pixels.
// A model of radius 1 at distance d is 20 / d markers wide.
function view(): LodView {
  const projection = perspective(mat4(), Math.PI / 2, 1, 1, 10000);
  const camera = lookAt(
    mat4(),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 0, -1),
    Float32Array.of(0, 1, 0),
  );
  return {
    viewProjection: multiply(mat4(), projection, camera),
    pixelsPerUnit: 100,
    markerPixels: 10,
  };
}

// Definition 1 has a model of radius 1; definition 2 has none.
function shapes(): DefShapes {
  const s = new DefShapes(3);
  s.set(1, [0, 0, 0], 1, true);
  return s;
}

function batch(units: Unit[]): UnitBatches {
  const b = new UnitBatches(16, 3);
  b.build(source(units), 1, shapes(), view());
  return b;
}

const fadeOfModel = (b: UnitBatches, i: number) => b.models[i * INSTANCE_FLOATS + 8];
const cutOfModel = (b: UnitBatches, i: number) => b.models[i * INSTANCE_FLOATS + 9];
const markerOnly = (b: UnitBatches, i: number) => b.others[i * INSTANCE_FLOATS + 9];

test("a model large on screen is drawn as the model only, fully", () => {
  const b = batch([{ def: 1, z: -10 }]);
  assert.deepEqual([b.modelCount, b.otherCount, fadeOfModel(b, 0)], [1, 0, 1]);
});

test("a model small on screen is drawn as its marker only", () => {
  const b = batch([{ def: 1, z: -40 }]);
  assert.deepEqual([b.modelCount, b.otherCount, markerOnly(b, 0)], [0, 1, 1]);
});

test("between the two, both are drawn with the model's share as fade", () => {
  const b = batch([{ def: 1, z: -15 }]);
  assert.deepEqual([b.modelCount, b.otherCount], [1, 1]);
  assert.ok(Math.abs((fadeOfModel(b, 0) as number) - 1 / 3) < 1e-6);
  assert.equal(b.others[10], fadeOfModel(b, 0));
});

test("a unit without a model keeps the box, sized and switched by the shader", () => {
  const b = batch([{ def: 2, z: -10 }]);
  assert.deepEqual([b.modelCount, b.otherCount, markerOnly(b, 0)], [0, 1, 0]);
});

test("units behind the camera or far to the side are culled", () => {
  const b = batch([
    { def: 1, z: 10 },
    { def: 2, z: -10, x: 100 },
  ]);
  assert.deepEqual([b.modelCount, b.otherCount, b.culled], [0, 0, 2]);
});

test("model instances are grouped by definition, in definition order", () => {
  const s = new DefShapes(3);
  s.set(1, [0, 0, 0], 1, true);
  s.set(2, [0, 0, 0], 1, true);
  const b = new UnitBatches(16, 3);
  const units = [
    { def: 2, z: -5, team: 7 },
    { def: 1, z: -5, team: 8 },
    { def: 2, z: -5, team: 9 },
  ];
  b.build(source(units), 1, s, view());
  assert.deepEqual([...b.ranges.subarray(0, b.rangeCount * 3)], [1, 0, 1, 2, 1, 2]);
  const teams = [0, 1, 2].map((i) => b.models[i * INSTANCE_FLOATS + 3]);
  assert.deepEqual(teams, [8, 7, 9]);
});

test("instances carry the interpolated place, the team and the orientation", () => {
  const b = batch([{ def: 1, z: -5, x: 0.5, team: 3 }]);
  assert.deepEqual([...b.models.subarray(0, 8)], [0.5, 0, -5, 3, 0, 0.25, 0, 0.75]);
});

test("a sphere's centre off the axis widens its radius", () => {
  const s = new DefShapes(2);
  s.set(1, [3, 2, 4], 1, true);
  assert.deepEqual([s.centreY[1], s.radius[1]], [2, 6]);
});

test("the frustum's planes keep what is in front of the camera", () => {
  const planes = frustumPlanes(view().viewProjection, new Float32Array(24));
  assert.equal(insideFrustum(planes, 0, 0, -100, 0), true);
  assert.equal(insideFrustum(planes, 0, 0, 100, 0), false);
  // The near plane is 1 in front of the camera: a sphere at the camera reaches it with radius > 1.
  assert.equal(insideFrustum(planes, 0, 0, 0, 1.5), true);
  assert.equal(insideFrustum(planes, 0, 0, 0, 0.5), false);
});

test("making the frustum's planes allocates nothing", () => {
  const { viewProjection } = view();
  const planes = new Float32Array(24);
  assert.ok(bytesPerCall(() => frustumPlanes(viewProjection, planes)) < NO_ALLOCATION);
});

test("a unit being built carries its model's draw height for the nanoframe", () => {
  const s = new DefShapes(2);
  s.set(1, [0, 1, 0], 1, true, -1, 3);
  assert.equal(drawHeight(s, 1, 0.25), 4);
  assert.equal(drawHeight(s, 1, 1), UNCUT);
  const b = batch([
    { def: 1, z: -5, flags: 4, built: 0.5 },
    { def: 1, z: -5, flags: 1, built: 0.5 }, // not being built: whole
  ]);
  assert.deepEqual([cutOfModel(b, 0), cutOfModel(b, 1)], [2, UNCUT]);
});

test("a damaged unit large on screen gets a health bar above it", () => {
  const b = batch([
    { def: 1, z: -5, health: 0.25, team: 2 },
    { def: 1, z: -5 }, // not damaged
    { def: 1, z: -5, health: 0.995 }, // BAR hides a bar from 99%
  ]);
  assert.equal(b.barCount, 1);
  assert.deepEqual(
    [...b.bars.subarray(0, BAR_FLOATS)],
    [0, 1.1, -5, 0.25, 1.2, 2, 0, 0].map(Math.fround),
  );
});

test("a unit being built gets a build bar, below its health bar when it has one", () => {
  const b = batch([
    { def: 1, z: -5, health: 0.5, flags: 4, built: 0.5 },
    { def: 1, z: -5, flags: 4, built: 0.25 }, // full health: the build bar alone, in the top row
  ]);
  const bar = (n: number) => [...b.bars.subarray(n * BAR_FLOATS, (n + 1) * BAR_FLOATS)];
  assert.equal(b.barCount, 3);
  assert.deepEqual([bar(0)[3], bar(0)[6], bar(0)[7]], [0.5, 0, 0]);
  assert.deepEqual([bar(1)[3], bar(1)[6], bar(1)[7]], [0.5, 1, 1]);
  assert.deepEqual([bar(2)[3], bar(2)[6], bar(2)[7]], [0.25, 0, 1]);
});

test("a damaged unit small on screen gets no bar; bars can be turned off", () => {
  assert.equal(batch([{ def: 1, z: -9, health: 0.5 }]).barCount, 0); // 2.2 markers across
  const b = new UnitBatches(16, 3);
  b.showBars = false;
  b.build(source([{ def: 1, z: -5, health: 0.5 }]), 1, shapes(), view());
  assert.equal(b.barCount, 0);
});

test("with markers off, a unit is a model at any size and bars are measured in 6-pixel markers", () => {
  const damaged = [{ def: 1, z: -7, health: 0.5 }]; // 2.9 markers of 10 pixels, 4.8 of 6
  assert.equal(batch(damaged).barCount, 0);
  const b = new UnitBatches(16, 3);
  b.build(source(damaged), 1, shapes(), { ...view(), markerPixels: 0 });
  assert.deepEqual([b.modelCount, b.otherCount, b.barCount], [1, 0, 1]);
  assert.equal(fadeOfModel(b, 0), 1);
});

// Icons: definition 1's icon is in cell 7, of size 1; a 2000 x 2000 view
// gives icons a half size of 5.75 pixels (BAR's scale 1.15), so a unit of radius 1
// is an icon beyond a distance of 100 / (0.9 · 5.75).
const SHAPE = { size: 1, radiusAdjust: false, isDefault: false, radius: 1 };
const ICONS = { cell: Int32Array.of(-1, 7, -1), shapes: [null, SHAPE, null] };

function withIcons(
  units: Unit[],
  groundDistance: number,
  icons = ICONS,
  rule = DEFAULT_ICON_RULE,
): UnitBatches {
  const b = new UnitBatches(16, 3);
  b.build(
    source(units),
    1,
    shapes(),
    { ...view(), viewWidth: 2000, viewHeight: 2000, iconSide: 2000, groundDistance, icons: rule },
    undefined,
    icons,
  );
  return b;
}

const icon = (b: UnitBatches, i: number) => [
  ...b.icons.subarray(i * ICON_FLOATS + 3, i * ICON_FLOATS + 7),
];

test("a far, small unit is drawn as its icon alone: team, half size, alpha, cell", () => {
  const b = withIcons([{ def: 1, z: -40, team: 3 }], 5000);
  assert.deepEqual([b.modelCount, b.otherCount, b.iconCount], [0, 0, 1]);
  assert.deepEqual(icon(b, 0), [3, 5.75, 1, 7]);
});

test("a selected unit's icon is marked to be drawn highlighted, another's not", () => {
  const b = new UnitBatches(16, 3);
  b.selected = (id) => id === 1;
  const far = {
    ...view(),
    viewWidth: 2000,
    viewHeight: 2000,
    iconSide: 2000,
    groundDistance: 5000,
  };
  b.build(
    source([
      { def: 1, z: -40 },
      { def: 1, z: -40 },
    ]),
    1,
    shapes(),
    far,
    undefined,
    ICONS,
  );
  const selected = (i: number) => b.icons[i * ICON_FLOATS + 7];
  assert.deepEqual([selected(0), selected(1)], [0, 1]);
});

test("the engine's radius decides when a unit is an icon, not its model's bounds", () => {
  const smaller = { ...ICONS, shapes: [null, { ...SHAPE, radius: 0.5 }, null] };
  assert.equal(withIcons([{ def: 1, z: -18 }], 5000).iconCount, 1); // its model, the icon over it
  assert.equal(withIcons([{ def: 1, z: -18 }], 5000).modelCount, 1);
  assert.equal(withIcons([{ def: 1, z: -18 }], 5000, smaller).modelCount, 0);
});

test("a unit larger on screen than its icon is its model, with the icon over it", () => {
  const b = withIcons([{ def: 1, z: -10 }], 5000);
  assert.deepEqual([b.modelCount, b.otherCount, b.iconCount], [1, 0, 1]);
});

test("near the ground the icon over a model is gone; the marker is never used", () => {
  const b = withIcons([{ def: 1, z: -40 }], 500);
  assert.deepEqual([b.modelCount, b.otherCount, b.iconCount], [1, 0, 0]);
});

test("units whose icon is not loaded, or under construction, keep the marker rule", () => {
  const b = withIcons(
    [
      { def: 2, z: -40 },
      { def: 1, z: -40, flags: Flags.BeingBuilt, built: 0.5 },
    ],
    5000,
  );
  assert.deepEqual([b.iconCount, b.otherCount], [0, 2]);
});

test("icons off: the marker rule", () => {
  const b = new UnitBatches(16, 3);
  b.showIcons = false;
  b.build(
    source([{ def: 1, z: -40 }]),
    1,
    shapes(),
    { ...view(), viewWidth: 2000, viewHeight: 2000, iconSide: 2000, groundDistance: 5000 },
    undefined,
    ICONS,
  );
  assert.deepEqual([b.iconCount, b.otherCount], [0, 1]);
});

test("an icon scale of 0: models whatever their size, also while built, and no icon", () => {
  const off = { ...DEFAULT_ICON_RULE, scale: 0 };
  const units = [
    { def: 1, z: -10 },
    { def: 1, z: -40 },
    { def: 1, z: -40, flags: Flags.BeingBuilt, built: 0.5 },
  ];
  const b = withIcons(units, 5000, ICONS, off);
  assert.deepEqual([b.modelCount, b.otherCount, b.iconCount], [3, 0, 0]);
});

test("an icon scale of 0: a small unit is its model also where its icon is not loaded", () => {
  const off = { ...DEFAULT_ICON_RULE, scale: 0 };
  const noIcon = { ...ICONS, cell: Int32Array.of(-1, -1, -1) };
  const b = withIcons([{ def: 1, z: -40 }], 5000, noIcon, off);
  assert.deepEqual([b.modelCount, b.otherCount], [1, 0]);
});

test("the units drawn as models are known, and those new to it since the last build listed", () => {
  const b = new UnitBatches(16, 3);
  b.build(
    source([
      { def: 1, z: -10 },
      { def: 1, z: -40 },
    ]),
    1,
    shapes(),
    view(),
  );
  assert.deepEqual([b.has(0), b.has(1)], [true, false]);
  assert.deepEqual(Array.from(b.fresh.subarray(0, b.freshCount)), [0]);
  b.build(
    source([
      { def: 1, z: -10 },
      { def: 1, z: -10 },
    ]),
    1,
    shapes(),
    view(),
  );
  assert.deepEqual([b.has(0), b.has(1)], [true, true]);
  assert.deepEqual(Array.from(b.fresh.subarray(0, b.freshCount)), [1]);
});

// A view: unit 0 hidden, unit 1 a radar contact 5 to the right, unit 2 visible.
const VIEW: Visibility = {
  modeOf: (id) => [Seen.Hidden, Seen.Radar, Seen.Visible][id] ?? Seen.Visible,
  radarError: (id, out, at) => {
    if (id !== 1) return false;
    out.set([5, 0, 0], at);
    return true;
  },
  knowsType: () => false,
  owns: () => true,
};

function inView(units: Unit[]): UnitBatches {
  const b = new UnitBatches(16, 3);
  b.build(
    source(units),
    1,
    shapes(),
    { ...view(), viewWidth: 2000, viewHeight: 2000, iconSide: 2000, groundDistance: 500 },
    undefined,
    { ...ICONS, defaultCell: 9 },
    VIEW,
  );
  return b;
}

test("in a team's view, a hidden unit is not drawn and a radar contact is the default icon where radar puts it", () => {
  const b = inView([
    { def: 1, z: -10 },
    { def: 1, z: -10 },
    { def: 1, z: -10 },
  ]);
  assert.deepEqual([b.modelCount, b.iconCount], [1, 1]);
  assert.equal(b.icons[0], 5); // x moved by the radar error
  assert.equal(b.icons[6], 9); // the default icon's cell
  assert.equal(b.has(0), false);
});

test("a click picks the drawn unit under it nearest the camera", () => {
  const units = [
    { def: 1, z: -10 },
    { def: 1, z: -20 },
    { def: 1, z: -10, x: 5 },
  ];
  const b = batch(units);
  const v = { ...view(), viewWidth: 200, viewHeight: 200, iconSide: 200 };
  assert.equal(b.pickAt(source(units), shapes(), v, 100, 100), 0);
  assert.equal(b.pickAt(source(units), shapes(), v, 2, 2), -1);
});

test("a box picks the drawn units in it", () => {
  const units = [
    { def: 1, z: -10 },
    { def: 1, z: -10, x: 5 },
  ];
  const b = batch(units);
  const v = { ...view(), viewWidth: 200, viewHeight: 200, iconSide: 200 };
  const out = new Uint32Array(4);
  assert.equal(b.pickBox(source(units), shapes(), v, [90, 90, 110, 110], out), 1);
  assert.equal(out[0], 0);
  assert.equal(b.pickBox(source(units), shapes(), v, [0, 0, 200, 200], out), 2);
});

test("a box that cuts a unit's edge without its middle picks it; one beside it does not", () => {
  const units = [{ def: 1, z: -10 }]; // its middle at (100, 100)
  const b = batch(units);
  const v = { ...view(), viewWidth: 200, viewHeight: 200, iconSide: 200 };
  const out = new Uint32Array(4);
  assert.equal(b.pickBox(source(units), shapes(), v, [102, 90, 140, 110], out), 1);
  assert.equal(b.pickBox(source(units), shapes(), v, [170, 90, 200, 110], out), 0);
});

const UPRIGHT = [0, 0, 0, 1];

// A wide, flat building of half sizes 8 x 2 x 8, as definition 1 (its sphere has radius 8).
function buildingShapes(): DefShapes {
  const s = new DefShapes(3);
  s.set(1, [0, 0, 0], 8, true, -2, 2);
  s.setBox(1, [-8, -2, -8], [8, 2, 8]);
  return s;
}

test("a model is picked where the ray meets its box's ellipsoid, not its bounding sphere", () => {
  const units = [{ def: 1, z: -20, turn: UPRIGHT }];
  const b = new UnitBatches(16, 3);
  const v = { ...view(), viewWidth: 200, viewHeight: 200, iconSide: 200 };
  b.build(source(units), 1, buildingShapes(), v);
  // 100 pixels per unit at distance 1: at distance 20 the ellipsoid is 40 px wide, 10 px high.
  assert.equal(b.pickAt(source(units), buildingShapes(), v, 100, 100), 0);
  assert.equal(b.pickAt(source(units), buildingShapes(), v, 100 + 35, 100), 0);
  assert.equal(b.pickAt(source(units), buildingShapes(), v, 100, 100 + 30), -1); // inside the sphere
});

test("a click beside a tall turret picks the building behind it, not the turret's sphere", () => {
  const units = [
    { def: 1, z: -30, turn: UPRIGHT }, // the building
    { def: 2, z: -19, turn: UPRIGHT }, // a narrow tower in front of it: a sphere of radius 6, a box of 1 x 6 x 1
  ];
  const shapes = () => {
    const s = buildingShapes();
    s.setBox(1, [-8, -2, -2], [8, 2, 2]);
    s.set(2, [0, 0, 0], 6, true, -6, 6);
    s.setBox(2, [-1, -6, -1], [1, 6, 1]);
    return s;
  };
  const b = new UnitBatches(16, 4);
  const v = { ...view(), viewWidth: 200, viewHeight: 200, iconSide: 200 };
  b.build(source(units), 1, shapes(), v);
  assert.equal(b.pickAt(source(units), shapes(), v, 121, 100), 0); // 4 elmos aside: the building
  assert.equal(b.pickAt(source(units), shapes(), v, 103, 100), 1); // on the tower
  assert.equal(b.pickAt(source(units), shapes(), v, 100, 100 - 20), 1); // its top
});

test("a unit inside a factory is picked before the factory, as the engine does", () => {
  const units = [
    { def: 1, z: -20, turn: UPRIGHT }, // a factory
    { def: 2, z: -20, turn: UPRIGHT, built: 0.3, flags: Flags.BeingBuilt }, // a unit in it
  ];
  const shapes = () => {
    const s = buildingShapes();
    s.set(2, [0, 0, 0], 2, true, -2, 2);
    s.setBox(2, [-2, -2, -2], [2, 2, 2]);
    return s;
  };
  const pickWith = (factory: boolean) => {
    const s = shapes();
    if (factory) s.factory[1] = 1;
    const b = new UnitBatches(16, 4);
    const v = { ...view(), viewWidth: 200, viewHeight: 200, iconSide: 200 };
    b.build(source(units), 1, s, v);
    return b.pickAt(source(units), s, v, 100, 100);
  };
  assert.equal(pickWith(true), 1, "the unit in the factory");
  assert.equal(pickWith(false), 0, "without the rule the nearest ingress is the building's");
});

test("a box's half sizes are enlarged by the selection scale", () => {
  const s = new DefShapes(2);
  s.setBox(1, [-10, 0, -2], [10, 4, 2], 1.5);
  assert.deepEqual(Array.from(s.box.subarray(6, 12)), [0, 2, 0, 15, 3, 3]);
});

const instanceAt = (b: UnitBatches, i: number) =>
  b.models.subarray(i * INSTANCE_FLOATS, (i + 1) * INSTANCE_FLOATS);
const lookOf = (b: UnitBatches, i: number) => instanceAt(b, i)[11] as number;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

// Units with these paralyses, and those cloaked, drawn as `seen` says.
function stateBatch(
  units: Unit[],
  { paralysis = {}, cloak = {} }: Record<string, Record<number, number>>,
  seen: number = Seen.Visible,
  s: DefShapes = shapes(),
): UnitBatches {
  const b = new UnitBatches(16, 3);
  b.states = { paralysisOf: (id) => paralysis[id] ?? 0, cloakOf: (id) => cloak[id] ?? 0 };
  const visibility = { ...FULL_VIEW, modeOf: () => seen };
  b.build(source(units), 1, s, view(), undefined, undefined, visibility);
  return b;
}

const UNIT = { def: 1, z: -2 };
const barsOf = (b: UnitBatches) =>
  Array.from({ length: b.barCount }, (_, i) => {
    const at = i * BAR_FLOATS;
    return [b.bars[at + 3], b.bars[at + 6], b.bars[at + 7]];
  });

test("a unit's paralysis follows the 1 of a built unit in its instance", () => {
  const b = stateBatch([UNIT, UNIT, UNIT], { paralysis: { 1: 0.5, 2: 9 } });
  near(lookOf(b, 0), 1);
  near(lookOf(b, 1), 1.5);
  near(lookOf(b, 2), 2.1);
});

test("cloaked units have ranges of their own, after the others", () => {
  const b = stateBatch([UNIT, UNIT, UNIT], { cloak: { 0: 0.5 } });
  assert.deepEqual([...b.ranges.subarray(0, 3)], [1, 0, 2]);
  assert.deepEqual([b.rangeCount, b.cloaked.rangeCount, b.modelCount], [1, 1, 3]);
  assert.deepEqual([...b.cloaked.ranges.subarray(0, 3)], [1, 2, 1]);
  near(lookOf(b, 2), 3.5);
});

test("a ghost shows neither its unit's cloak nor its paralysis", () => {
  const b = stateBatch([UNIT, UNIT], { cloak: { 0: 1 }, paralysis: { 1: 2 } }, Seen.Ghost);
  assert.deepEqual([b.cloaked.rangeCount, lookOf(b, 0), lookOf(b, 1)], [0, 1, 1]);
  assert.equal(b.barCount, 0);
});

test("a paralysed unit has a bar under its health, of another kind once it is stunned", () => {
  const b = stateBatch([{ ...UNIT, health: 0.5 }, UNIT], { paralysis: { 0: 0.5, 1: 1.5 } });
  assert.deepEqual(barsOf(b), [
    [0.5, 0, Bar.health],
    [0.5, 1, Bar.emp],
    [1.5, 0, Bar.paralysed],
  ]);
});

// The bars of a damaged unit of a definition that hides its damage, half paralysed and shielded.
function commanderBars(owned: boolean): number[][] {
  const hiding = shapes();
  hiding.hidesDamage[1] = 1;
  const b = new UnitBatches(16, 3);
  b.states = { paralysisOf: () => 0.5, cloakOf: () => 0 };
  b.reported = new UnitBars();
  (b.reported as UnitBars).set([{ id: 0, bar: "shield", value: 0.25 }]);
  const visibility = { ...FULL_VIEW, owns: () => owned };
  const commander = source([{ ...UNIT, health: 0.5 }]);
  b.build(commander, 1, hiding, view(), undefined, undefined, visibility);
  return barsOf(b);
}

test("an enemy commander shows its shield, not its health or paralysis", () => {
  assert.deepEqual(commanderBars(false), [[0.25, 0, Bar.shield]]);
});

test("one's own commander shows all its bars", () => {
  assert.deepEqual(commanderBars(true), [
    [0.5, 0, Bar.health],
    [0.5, 1, Bar.emp],
    [0.25, 2, Bar.shield],
  ]);
});

test("a damaged unit is worn only in sight, and only if its definition wears", () => {
  const damaged = { ...UNIT, team: 3, health: 0.5 };
  const worn = shapes();
  worn.wear[1] = wearRule("armstump");
  const teamOf = (seen: number, s: DefShapes) =>
    instanceAt(stateBatch([damaged], {}, seen, s), 0)[3];
  assert.equal(teamOf(Seen.Visible, worn), teamAndWear(3, 0.5, 0));
  assert.equal(teamOf(Seen.Ghost, worn), 3);
  assert.equal(teamOf(Seen.Visible, shapes()), 3);
});

test("a numbered unit has its own number in its team, worn or not", () => {
  const b = new UnitBatches(16, 3);
  b.numbered = true;
  b.build(source([UNIT, { ...UNIT, team: 3 }]), 1, shapes(), view());
  assert.equal(instanceAt(b, 1)[3], teamWearAndUnit(3, 0, 1));
});

test("a built unit of measured ones carries its model's height, below 0", () => {
  const b = new UnitBatches(16, 3);
  b.measured = true;
  b.build(source([UNIT]), 1, shapes(), view());
  assert.equal(cutOfModel(b, 0), -drawHeight(shapes(), UNIT.def, 0));
});

test("a unit a few pixels across is drawn without a shadow", () => {
  const casts = (z: number) => {
    const b = new UnitBatches(16, 3);
    b.build(source([{ def: 1, z }]), 1, shapes(), { ...view(), markerPixels: 0 });
    return [b.rangeCount, b.casting.rangeCount];
  };
  assert.deepEqual(casts(-10), [1, 1]); // 20 pixels
  assert.deepEqual(casts(-50), [1, 0]); // 4 pixels
});

// The bars of a damaged unit `distance` away with a shield, a reload that is over and a stockpile.
function reportedBars(distance: number): number[][] {
  const reported = new UnitBars();
  reported.set([
    { id: 0, bar: "shield", value: 0.5 },
    { id: 0, bar: "reload", value: [0, 0] },
    { id: 0, bar: "stockpile", value: 2.5 },
  ]);
  const b = new UnitBatches(16, 3);
  b.reported = reported;
  b.build(source([{ def: 1, z: -distance, health: 0.5 }]), 1, shapes(), view());
  return barsOf(b);
}

test("the bars the page reports follow the unit's own, those with a value of 0 left out", () => {
  assert.deepEqual(reportedBars(3), [
    [0.5, 0, Bar.health],
    [0.5, 1, Bar.shield],
    [2.5, 2, Bar.stockpile],
  ]);
});

test("from further off a unit has its health bar alone", () => {
  assert.deepEqual(reportedBars(4), [[0.5, 0, Bar.health]]);
});

test("with levels of detail near and far units of one definition are ranges of their own", () => {
  const b = new UnitBatches(16, 3);
  b.setDetail(1);
  b.detail.set(1, [0, 0.12]); // the coarser one is off by a pixel 12 units away
  for (const level of [1, 2]) b.detail.setLoaded(1, level, true);
  const units = source([
    { def: 1, z: -5 },
    { def: 1, z: -18 },
    { def: 1, z: -6 },
  ]);
  b.build(units, 1, shapes(), { ...view(), markerPixels: 0 });
  assert.deepEqual([...b.ranges.subarray(0, b.rangeCount * 3)], [1, 0, 2, 1, 2, 1]);
  assert.deepEqual([...b.levels.subarray(0, b.rangeCount)], [1, 2]);
  assert.equal(b.models[2 * INSTANCE_FLOATS + 2], -18);
});

test("without, a definition is one range, as its own model", () => {
  const b = batch([
    { def: 1, z: -5 },
    { def: 1, z: -9 },
  ]);
  assert.deepEqual([b.rangeCount, b.levels[0]], [1, 0]);
});

test("a unit that changes its level is drawn at both for a moment, one where the other is not", () => {
  const b = new UnitBatches(16, 3);
  b.reserveIds(16);
  b.setDetail(1);
  b.detail.set(1, [0, 0.12]);
  for (const level of [1, 2]) b.detail.setLoaded(1, level, true);
  const buildAt = (z: number, now: number) =>
    b.build(source([{ def: 1, z }]), 1, shapes(), { ...view(), markerPixels: 0, now });
  buildAt(-18, 1000);
  assert.equal(b.modelCount, 1);
  buildAt(-5, 1100);
  buildAt(-5, 1175);
  assert.deepEqual([...b.levels.subarray(0, b.rangeCount)], [1, 2]);
  assert.deepEqual([fadeOfModel(b, 0), fadeOfModel(b, 1)], [0.25, 1.25]);
  assert.deepEqual([...b.partly.subarray(0, b.rangeCount)], [1, 1]);
  buildAt(-5, 1100 + 300);
  assert.deepEqual([b.modelCount, b.levels[0], fadeOfModel(b, 0), b.partly[0]], [1, 1, 1, 0]);
});

test("build time shares the construction row and uses only progress seen in game time", () => {
  const b = new UnitBatches(16, 3);
  const draw = (frame: number, built: number, seen: number = Seen.Visible) => {
    const units = source([{ def: 1, z: -5, health: 0.1, flags: Flags.BeingBuilt, built }]);
    b.build({ ...units, frame }, 1, shapes(), view(), undefined, undefined, {
      ...FULL_VIEW,
      modeOf: () => seen,
    });
    return barsOf(b).filter((bar) => bar[2] === Bar.buildTime);
  };
  assert.deepEqual(draw(90, 0.25), []);
  assert.deepEqual(draw(105, 0.375), [[3, 1, Bar.buildTime]]);
  assert.deepEqual(draw(105, 0.375), [[3, 1, Bar.buildTime]]);
  assert.deepEqual(draw(120, 0.375), []); // stalled
  assert.deepEqual(draw(135, 0.5), [[2, 1, Bar.buildTime]]);
  assert.deepEqual(draw(140, 0.52, Seen.Radar), []);
  assert.deepEqual(draw(150, 0.625), []);
  assert.deepEqual(draw(165, 0.75), [[1, 1, Bar.buildTime]]);
  b.buildTimes.restart();
  assert.deepEqual(draw(180, 0.875), []);
  assert.deepEqual(draw(195, 1), []);
});

test("construction samples never carry over to another unit or a rewind", () => {
  const b = new UnitBatches(1, 3);
  b.reserveIds(201);
  const times = b.buildTimes;
  assert.equal(times.seconds(200, 1, 1, 100, 0.25), 0);
  assert.equal(times.seconds(200, 1, 2, 115, 0.375), 3);
  assert.equal(times.seconds(200, 2, 3, 130, 0.5), 0);
  assert.equal(times.seconds(200, 2, 4, 95, 0.625), 0);
  assert.equal(times.seconds(200, 2, 5, 110, 0.25), 0);
  assert.equal(times.seconds(200, 2, 7, 125, 0.5), 0);
});
