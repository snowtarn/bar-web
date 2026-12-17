// Pixel checks of the viewer's interface on the synthetic page, with the
// playback paused (the page publishes the view itself, as the engine side would):
//   - a selected unit has its ring on the ground, centred under it and around it,
//     and none once it is no longer selected;
//   - in ally team 1's view a unit of ally team 0 that it does not see is not
//     drawn, and is once it is in its line of sight;
//   - the ground out of that team's line of sight is darker than in it (fog),
//     and is not in the full view;
//   - with the fog's blend held halfway after a second grid, the
//     ground where the grids differ is halfway between them; the fog's edge
//     changes in small steps over several pixels;
//   - the minimap, placed on the canvas, shows the camera's outline
//     moved in every frame while the camera moves, and the units' dots, and
//     is drawn in every frame.

import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { classExtent, PixelClass } from "../../../../renderer/ts/scene/dist/index.js";
import { askPlayback } from "../viewer/session.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { meanColourIn } from "./field-check.mjs";
import {
  fogEdge,
  judgeFog,
  judgeFogBlend,
  judgeFogEdge,
  judgeHidden,
  judgeMinimap,
  judgeRing,
} from "./judges.mjs";

const HALF = 120; // world units around the tank
const FOG_HALF = 700; // around the line between seen and unseen ground
const SAMPLE = 400; // world units either side of that line the ground is sampled at
const REGION = 40; // pixels around each sample point
const SETTLE_S = 0.3;
const SNAPSHOT_WIDTH = 600;
const VIEW_LOS = 1;
const BAND_CELLS = 6; // the second grid sees this many cells further east
const EDGE_HALF = 300; // world units either side of the edge the fog's profile spans
const PROFILE_Z = 250; // world units south of the tank the profile and the samples are taken
const MINIMAP_PLACE = { x: 8, y: 8, width: 240, height: 240 };
const MINIMAP_STEPS = 5; // frames the camera moves in, a step each
const MINIMAP_STEP = 150; // world units

async function read(viewer, publish) {
  const frame = publish();
  await until(() => viewer.units.frame >= frame);
  await seconds(SETTLE_S);
  return { classes: await viewer.readCanvas({ classes: true }), colour: await viewer.readCanvas() };
}

const brightness = (rgb) => (rgb ? rgb[0] + rgb[1] + rgb[2] : 0);

function groundAround(viewer, image, x, z) {
  const p = viewer.screenPoint(x, viewer.groundHeight(x, z), z);
  const region = [p.x - REGION, p.y - REGION, p.x + REGION, p.y + REGION].map(Math.round);
  return brightness(meanColourIn(image, PixelClass.Terrain, region));
}

async function ringCheck(viewer, scene) {
  viewer.focus(...scene.at, HALF);
  viewer.setSelection([0]);
  const selected = await read(viewer, () => scene.publishView(-1, 0));
  viewer.setSelection([]);
  const none = await read(viewer, () => scene.publishView(-1, 0));
  const ring = classExtent(selected.classes, PixelClass.Selection);
  const drawn = {
    ring,
    unit: classExtent(selected.classes, PixelClass.Model),
    base: viewer.screenPoint(...scene.at),
    afterDeselect: classExtent(none.classes, PixelClass.Selection).pixels,
  };
  return { drawn, problems: judgeRing(drawn), snapshot: selected.colour };
}

async function hiddenCheck(viewer, scene) {
  viewer.focus(...scene.at, HALF);
  const unseen = await read(viewer, () => scene.publishView(1, 0));
  const seen = await read(viewer, () => scene.publishView(1, VIEW_LOS));
  const drawn = {
    unseen: classExtent(unseen.classes, PixelClass.Model).pixels,
    seen: classExtent(seen.classes, PixelClass.Model).pixels,
  };
  return { drawn, problems: judgeHidden(drawn), snapshot: unseen.colour };
}

async function fogCheck(viewer, scene) {
  const [, y, z] = scene.at;
  viewer.focus(scene.middleX, y, z, FOG_HALF);
  const ratio = (image) =>
    groundAround(viewer, image, scene.middleX + SAMPLE, z) /
    Math.max(1, groundAround(viewer, image, scene.middleX - SAMPLE, z));
  const team = await read(viewer, () => scene.publishView(1, VIEW_LOS));
  const all = await read(viewer, () => scene.publishView(-1, VIEW_LOS));
  const drawn = { teamView: ratio(team), fullView: ratio(all) };
  return { drawn, problems: judgeFog(drawn), snapshot: team.colour };
}

// The canvas as the next frame draws it (nothing published).
async function readNow(viewer) {
  await seconds(SETTLE_S);
  return viewer.readCanvas();
}

// Brightness of the pixel nearest world point (x, z) on the ground.
function pixelAt(viewer, image, x, z) {
  const p = viewer.screenPoint(x, viewer.groundHeight(x, z), z);
  const at = Math.round(p.y) * image.bytesPerRow + Math.round(p.x) * 4;
  return image.bytes[at] + image.bytes[at + 1] + image.bytes[at + 2];
}

// The fog at (x, z): the team view's brightness as a share of the full view's.
function fogAt(viewer, team, full, x, z) {
  return pixelAt(viewer, team, x, z) / Math.max(1, pixelAt(viewer, full, x, z));
}

async function fogBlendCheck(viewer, scene) {
  const z = scene.at[2] + PROFILE_Z;
  viewer.focus(scene.middleX, scene.at[1], scene.at[2], FOG_HALF);
  const full = (await read(viewer, () => scene.publishView(-1, VIEW_LOS))).colour;
  const first = (await read(viewer, () => scene.publishView(1, VIEW_LOS))).colour;
  viewer.holdFog(0.5);
  const between = (
    await read(viewer, () => scene.publishView(1, VIEW_LOS, scene.seenWestOf(BAND_CELLS)))
  ).colour;
  viewer.holdFog(0);
  const before = await readNow(viewer);
  viewer.holdFog(1);
  const after = await readNow(viewer);
  viewer.holdFog(null);
  const x = scene.middleX + (BAND_CELLS / 2) * scene.cell;
  const blend = {
    before: fogAt(viewer, before, full, x, z),
    between: fogAt(viewer, between, full, x, z),
    after: fogAt(viewer, after, full, x, z),
  };
  const profile = [];
  for (let wx = scene.middleX - EDGE_HALF; wx <= scene.middleX + EDGE_HALF; wx += 2)
    profile.push(fogAt(viewer, first, full, wx, z));
  const edge = fogEdge(profile);
  return {
    drawn: { blend, edge },
    problems: [...judgeFogBlend(blend), ...judgeFogEdge(edge)],
    snapshot: between,
  };
}

// The centre of the camera's outline (light grey pixels) in the minimap's rectangle, or null.
function outlineCentre(image, [x0, y0, w, h]) {
  const [r, b] = image.bgra ? [2, 0] : [0, 2];
  let [sx, sy, n] = [0, 0, 0];
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      const at = y * image.bytesPerRow + x * 4;
      const [cr, cg, cb] = [image.bytes[at + r], image.bytes[at + 1], image.bytes[at + b]];
      if (Math.min(cr, cg, cb) < 200 || Math.max(cr, cg, cb) - Math.min(cr, cg, cb) > 25) continue;
      sx += x;
      sy += y;
      n++;
    }
  return n === 0 ? null : [sx / n, sy / n];
}

// Pixels of a team's colour (0..1 channels) in the rectangle.
function teamPixels(image, [x0, y0, w, h], colour) {
  const [r, b] = image.bgra ? [2, 0] : [0, 2];
  const want = colour.map((c) => c * 255);
  let n = 0;
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      const at = y * image.bytesPerRow + x * 4;
      const d = Math.hypot(
        image.bytes[at + r] - want[0],
        image.bytes[at + 1] - want[1],
        image.bytes[at + b] - want[2],
      );
      if (d < 30) n++;
    }
  return n;
}

async function minimapCheck(viewer, scene) {
  viewer.focus(...scene.at, FOG_HALF);
  await read(viewer, () => scene.publishView(-1, VIEW_LOS));
  viewer.setMinimapPlace(MINIMAP_PLACE);
  await seconds(SETTLE_S);
  const d = viewer.pixelRatio;
  const rect = [MINIMAP_PLACE.x, MINIMAP_PLACE.y, MINIMAP_PLACE.width, MINIMAP_PLACE.height].map(
    (v) => Math.round(v * d),
  );
  const [frames, minimapFrames] = [viewer.framesDrawn, viewer.minimapFrames];
  const outlines = [];
  let last = null;
  for (let i = 0; i < MINIMAP_STEPS; i++) {
    viewer.camera.target[0] += MINIMAP_STEP;
    viewer.cameraMoved();
    last = await viewer.readCanvas();
    outlines.push(outlineCentre(last, rect));
  }
  const drawn = {
    outlines,
    dots: teamPixels(last, rect, viewer.teams[0].colour),
    framesDrawn: viewer.framesDrawn - frames,
    minimapFrames: viewer.minimapFrames - minimapFrames,
  };
  viewer.setMinimapPlace(null);
  return { drawn, problems: judgeMinimap(drawn), snapshot: last };
}

export async function checkView(viewer, scene) {
  await askPlayback(viewer, { speed: 0, paused: true });
  const checks = {
    ring: await ringCheck(viewer, scene),
    hidden: await hiddenCheck(viewer, scene),
    fog: await fogCheck(viewer, scene),
    fogBlend: await fogBlendCheck(viewer, scene),
    minimap: await minimapCheck(viewer, scene),
  };
  await read(viewer, () => scene.publishView(-1, 0)); // back to the full view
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
