// Whether the game can run in this frame. Where it cannot, the Play button opens the site's own
// page in a new tab.

import {
  archParam,
  engineArch,
  engineDevice,
  engineMissing,
  needOf,
} from "../../ui/engine-support.mjs";
import { keepsFiles } from "../viewer/engine-problems.mjs";

function hasWebGl2({ OffscreenCanvas }) {
  const gl = OffscreenCanvas && new OffscreenCanvas(1, 1).getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

async function canDraw(env) {
  const adapter = await env.navigator.gpu?.requestAdapter().catch(() => null);
  return Boolean(adapter) || hasWebGl2(env);
}

// A computer without storage holds the files in memory, a phone has too little.
const hasRoom = (device, storage) =>
  keepsFiles(device, storage).then(
    () => true,
    () => false,
  );

/** What is missing ("isolated", "memory", "memory64", "graphics", "storage"), or null. */
export async function missingHere(params, env = globalThis) {
  const device = engineDevice(env, { withIsolation: true });
  const missing = engineMissing(device, engineArch(archParam(params), device, true));
  if (missing) return needOf(missing);
  if (!(await canDraw(env))) return "graphics";
  return (await hasRoom(device, env.navigator.storage)) ? null : "storage";
}
