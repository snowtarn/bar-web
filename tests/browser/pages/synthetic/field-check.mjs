// The pixel checks of the battlefield, on the synthetic page:
// with the playback paused, the page's engine side publishes frames with one
// subject each, and close-ups read back in class mode must show
//   - a tilted unit leaning the way its orientation says (against the same
//     unit upright),
//   - a unit under construction drawn whole, its upper part in team colour (against it built),
//   - a health bar above a damaged unit, filled as far as its health,
//   - a wreck (a feature with a model) and an engine tree (a shape) where the
//     feature table puts them.

import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { classExtent, PixelClass } from "../../../../renderer/ts/scene/dist/index.js";
import { askPlayback } from "../viewer/session.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { judgeBar, judgeConstruction, judgeFeatures, judgeTilt } from "./judges.mjs";

const HALF = 40; // world units around a unit
const FEATURE_HALF = 70; // around the two features
const SETTLE_S = 0.3; // after the frame arrived: interpolation has ended
const SIDE_PITCH = 0.2; // radians above the horizon
const SNAPSHOT_WIDTH = 600;

// Publishes a scene and reads back its class and colour images once drawn
// (and once the models it brought are loaded).
async function read(viewer, publish) {
  const frame = publish();
  await until(() => viewer.units.frame >= frame);
  await viewer.modelsSettled();
  await seconds(SETTLE_S);
  return { classes: await viewer.readCanvas({ classes: true }), colour: await viewer.readCanvas() };
}

const models = (image) => classExtent(image.classes, PixelClass.Model);
const above = ([x, y, z], dy) => [x, y + dy, z];

// The screen displacement of the model's centre when it turns by `tilt` (a
// quaternion) about its base at `at`, with the model's centre `centreY` above it.
function expectedShift(viewer, at, centreY, tilt) {
  const [x, y, z, w] = tilt;
  // The image of (0, centreY, 0): centreY times the quaternion's up vector.
  const up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
  const upright = viewer.screenPoint(at[0], at[1] + centreY, at[2]);
  const turned = viewer.screenPoint(...up.map((u, i) => at[i] + u * centreY));
  return { x: turned.x - upright.x, y: turned.y - upright.y };
}

async function tiltCheck(viewer, scene) {
  viewer.focus(...scene.at, HALF);
  const upright = await read(viewer, () => scene.publish({ orientation: [0, 0, 0, 1] }));
  const tilted = await read(viewer, () => scene.publish({ orientation: scene.tilt }));
  const centreY = viewer.modelBounds(scene.def)?.centreY ?? 0;
  const shift = expectedShift(viewer, scene.at, centreY, scene.tilt);
  const result = { upright: models(upright), tilted: models(tilted), expectedShift: shift };
  return { ...result, problems: judgeTilt(result), snapshot: tilted.colour };
}

// From the side (a low camera): a unit under construction against it
// built; the colour of its upper quarter against its team's.
async function constructionCheck(viewer, scene) {
  const pitch = viewer.camera.pitch;
  viewer.camera.pitch = SIDE_PITCH;
  viewer.focus(...scene.at, HALF);
  const whole = await read(viewer, () => scene.publish({}));
  const half = await read(viewer, () => scene.publish({ flags: 4, built: scene.built }));
  viewer.camera.pitch = pitch;
  const building = models(half);
  const top = [0, 0, Infinity, building.minY + (building.maxY - building.minY) / 4];
  const result = {
    whole: models(whole),
    building,
    built: scene.built,
    upperColour: meanColourIn(half, PixelClass.Model, top),
    teamColour: viewer.teams[0]?.colour ?? null,
  };
  return { ...result, problems: judgeConstruction(result), snapshot: half.colour };
}

// The mean colour (0..1) of the pixels of a class in a region [x0, y0, x1, y1).
export function meanColourIn({ classes, colour }, pixelClass, [x0, y0, x1, y1]) {
  const sum = [0, 0, 0];
  let n = 0;
  const [r, b] = colour.bgra ? [2, 0] : [0, 2];
  const red = classes.bgra ? 2 : 0;
  for (let y = Math.max(0, y0); y < Math.min(classes.height, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(classes.width, x1); x++) {
      if (classes.bytes[y * classes.bytesPerRow + x * 4 + red] !== pixelClass) continue;
      const at = y * colour.bytesPerRow + x * 4;
      sum[0] += colour.bytes[at + r];
      sum[1] += colour.bytes[at + 1];
      sum[2] += colour.bytes[at + b];
      n++;
    }
  return n === 0 ? null : sum.map((s) => s / n / 255);
}

// The share of the bar's middle row that is its fill (bright), not its dark frame.
function fillShare(colour, bar) {
  const row = Math.round((bar.minY + bar.maxY) / 2);
  const [r, b] = colour.bgra ? [2, 0] : [0, 2];
  let bright = 0;
  for (let x = bar.minX; x <= bar.maxX; x++) {
    const at = row * colour.bytesPerRow + x * 4;
    if (Math.max(colour.bytes[at + r], colour.bytes[at + 1], colour.bytes[at + b]) > 80) bright++;
  }
  return bright / (bar.maxX - bar.minX + 1);
}

async function barCheck(viewer, scene) {
  viewer.focus(...scene.at, HALF);
  const image = await read(viewer, () => scene.publish({ health: scene.health }));
  const bar = classExtent(image.classes, PixelClass.Bar);
  const fill = bar.pixels > 0 ? fillShare(image.colour, bar) : 0;
  const result = { bar, unit: models(image), fill, health: scene.health };
  return { ...result, problems: judgeBar(result), snapshot: image.colour };
}

async function featureCheck(viewer, scene) {
  const centre = scene.wreck.map((p, i) => (p + scene.tree[i]) / 2);
  viewer.focus(...centre, FEATURE_HALF);
  const image = await read(viewer, scene.publishFeatures);
  const middle = viewer.screenPoint(...centre).x;
  const { width, height } = image.classes;
  const [left, right] = [
    [0, 0, middle, height],
    [middle, 0, width, height],
  ];
  const wreckLeft = viewer.screenPoint(...scene.wreck).x < middle;
  const drawn = {
    wreck: {
      seen: classExtent(image.classes, PixelClass.Feature, wreckLeft ? left : right),
      expected: viewer.screenPoint(
        ...above(scene.wreck, viewer.featureBounds(scene.wreckDef)?.centreY ?? 0),
      ),
    },
    tree: {
      seen: classExtent(image.classes, PixelClass.Feature, wreckLeft ? right : left),
      expected: viewer.screenPoint(...above(scene.tree, scene.treeCentreY)),
    },
  };
  scene.removeFeatures();
  return { drawn, problems: judgeFeatures(drawn, width), snapshot: image.colour };
}

// scenes: {tilt, construction, bar, features} as synthetic.mjs makes them: a
// unit scene is {def, at: [x, y, z], publish(overrides) -> frame} and its
// tilt (a quaternion), built or health; the feature scene is {wreck, tree:
// [x, y, z], wreckDef, treeCentreY, publishFeatures() -> frame, removeFeatures()}.
export async function checkBattlefield(viewer, scenes) {
  await askPlayback(viewer, { speed: 0, paused: true });
  const checks = {
    tilt: await tiltCheck(viewer, scenes.tilt),
    construction: await constructionCheck(viewer, scenes.construction),
    bar: await barCheck(viewer, scenes.bar),
    features: await featureCheck(viewer, scenes.features),
  };
  await askPlayback(viewer, { speed: 0, paused: false });
  const snapshots = {};
  for (const [name, check] of Object.entries(checks)) {
    snapshots[name] = await pngDataUrl(check.snapshot, SNAPSHOT_WIDTH);
    delete check.snapshot;
  }
  const problems = Object.entries(checks).flatMap(([name, c]) =>
    c.problems.map((p) => `${name}: ${p}`),
  );
  return { ...checks, snapshots, problems };
}
