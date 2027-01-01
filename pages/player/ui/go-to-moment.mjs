// A control that shows a moment of the replay: the picture a little before it with the camera at
// its place. The same control again, or Escape, goes back to the frame and the camera from before.

import { cameraPose, moveCamera } from "./move-camera.mjs";
import { seekByToggle } from "./seeks.mjs";

const LEAD_SECONDS = 5;
const FARTHEST = 3000; // elmos: from farther away a fight is only icons

// The camera at `place`, turned as it is, and near enough to see what happens there.
function lookAt({ viewer }, { x, z }) {
  const { distance } = cameraPose(viewer);
  moveCamera(viewer, { x, z, distance: Math.min(distance, FARTHEST) });
}

function goBack(ctx) {
  if (ctx.cameraBefore) moveCamera(ctx.viewer, ctx.cameraBefore);
}

/** Goes to just before `frame`; `place` is {x, z}, or null to leave the camera. */
export async function goToMoment(ctx, { key, frame, place }) {
  const { first, perSecond } = ctx.transport;
  const from = ctx.transport.frame();
  const camera = ctx.viewer ? cameraPose(ctx.viewer) : null;
  const { undo, done } = seekByToggle(ctx, key, Math.max(first, frame - LEAD_SECONDS * perSecond));
  if (!undo) {
    ctx.cameraBefore = place && camera;
    ctx.undo.push("seek", () => {
      ctx.bar.seek(from);
      goBack(ctx);
    });
  }
  await done;
  if (undo) return goBack(ctx);
  if (!ctx.cameraBefore) return;
  ctx.followCamera(null);
  lookAt(ctx, place);
}
