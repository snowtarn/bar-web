// The graphics device lost during a game. Nothing can be drawn any more, so the engine stops with
// it, and a server frees our name for the reloaded page as after a closed tab.

import { lostMessage } from "../../../renderer/ts/scene/dist/index.js";
import { GPU_LOST } from "./game-failure.mjs";

// Sets run.onGpuLost, the viewer's callback. Resolves to the game's end once the device is lost,
// never for a game already over or on its way out.
export function graphicsLost(run, stopEngine) {
  return new Promise((resolve) => {
    run.onGpuLost = (lost) => {
      console.warn(lostMessage(lost));
      if (run.finished || run.leaving) return;
      run.finished = true;
      stopEngine();
      resolve({ error: GPU_LOST });
    };
  });
}
