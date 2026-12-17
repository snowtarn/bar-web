// The pixel check that projectiles and explosions are drawn where the render
// interface says they are. With the playback paused, the page's engine
// side publishes one frame with no units, a projectile whose keyframe is some
// frames old (so its place comes from the motion rule) and an explosion; a
// close-up read back in class mode must show shot and effect pixels centred
// where the viewer projects the interface's positions.

import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { classCentre, PixelClass } from "../../../../renderer/ts/scene/dist/index.js";
import { askPlayback } from "../viewer/session.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { judgeShots } from "./judges.mjs";

const HALF = 90; // world units around the scene
const SETTLE_S = 0.3; // after the frame arrived: drawing has reached it
const SNAPSHOT_WIDTH = 600;

// publish(): the engine side publishes the frame and returns
// {frame, projectile: [x, y, z], explosion: [x, y, z], done()}: where they are
// at that frame, and how to take the projectile away again.
export async function checkShotsDrawn(viewer, publish) {
  await askPlayback(viewer, { speed: 0, paused: true });
  const scene = publish();
  const centre = scene.projectile.map((p, i) => (p + scene.explosion[i]) / 2);
  viewer.focus(centre[0], centre[1], centre[2], HALF);
  await until(() => viewer.units.frame >= scene.frame);
  await seconds(SETTLE_S);
  const classes = await viewer.readCanvas({ classes: true });
  const colour = await viewer.readCanvas();
  scene.done();
  await askPlayback(viewer, { speed: 0, paused: false });
  const drawn = {
    projectile: {
      seen: classCentre(classes, PixelClass.Shot),
      expected: viewer.screenPoint(...scene.projectile),
    },
    explosion: {
      seen: classCentre(classes, PixelClass.Effect),
      expected: viewer.screenPoint(...scene.explosion),
    },
  };
  return {
    drawn,
    drawnFrame: viewer.drawnFrame(),
    snapshot: await pngDataUrl(colour, SNAPSHOT_WIDTH),
    problems: judgeShots(drawn, classes.width),
  };
}
