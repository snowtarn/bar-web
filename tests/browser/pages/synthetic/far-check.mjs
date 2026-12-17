// The pixel checks of far units and nano streams, on the synthetic page: with the
// playback paused, the page's engine side publishes one subject at a time, and
// pictures read back in class mode must show
//   - the tanks, seen from far away, drawn as their icon (whose image is in the
//     synthetic files) rather than as markers,
//   - a tank building the factory: its nano stream between the two.

import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { classExtent, PixelClass } from "../../../../renderer/ts/scene/dist/index.js";
import { askPlayback } from "../viewer/session.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { judgeBuildStream, judgeIcons } from "./judges.mjs";

const SETTLE_S = 0.3;
const FAR = 7000; // camera distance for the icons: beyond the engine's icon fade (3000)
const STREAM_HALF = 110; // world units around the builder and its target
const SNAPSHOT_WIDTH = 600;

async function read(viewer, publish) {
  const frame = publish();
  await until(() => viewer.units.frame >= frame);
  await viewer.modelsSettled();
  await viewer.iconsSettled();
  await seconds(SETTLE_S);
  return { classes: await viewer.readCanvas({ classes: true }), colour: await viewer.readCanvas() };
}

async function iconCheck(viewer, scene) {
  viewer.focus(...scene.centre, 100);
  viewer.camera.distance = FAR;
  const image = await read(viewer, scene.publish);
  const icons = classExtent(image.classes, PixelClass.Icon);
  const markers = classExtent(image.classes, PixelClass.Marker);
  const result = { icons, markers, drawn: viewer.drawn.icons };
  return { ...result, problems: judgeIcons(result), snapshot: image.colour };
}

async function streamCheck(viewer, scene) {
  const middle = scene.builder.map((p, i) => (p + scene.target[i]) / 2);
  viewer.focus(...middle, STREAM_HALF);
  const image = await read(viewer, scene.publish);
  scene.done();
  const stream = classExtent(image.classes, PixelClass.Build);
  const result = {
    stream,
    builder: viewer.screenPoint(...scene.builder),
    target: viewer.screenPoint(...scene.target),
  };
  return { ...result, problems: judgeBuildStream(result), snapshot: image.colour };
}

// scenes: {icons: {centre, publish() -> frame}, stream: {builder, target: [x, y, z],
// publish() -> frame, done()}} as synthetic.mjs makes them.
export async function checkFar(viewer, scenes) {
  await askPlayback(viewer, { speed: 0, paused: true });
  const checks = {
    icons: await iconCheck(viewer, scenes.icons),
    stream: await streamCheck(viewer, scenes.stream),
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
