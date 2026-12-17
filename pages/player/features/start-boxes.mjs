// Start boxes feature: the ally teams' boxes and start positions on the minimap before the game
// starts, asked of the engine four times a second. `?startboxes=always` keeps them all game.

import { feature } from "./manifest.mjs";
import { readStartAnswer, startShapes } from "./start-boxes-model.mjs";
import { withOutline } from "./start-placing-model.mjs";

const POLL_MS = 250;
const KEPT_POLL_MS = 1000;

const keepsThem = () =>
  new URLSearchParams(globalThis.location?.search).get("startboxes") === "always";

// Polygon outlines come from the setup's `startOutlines`.
function outlined(answer, outlines, viewer) {
  if (!outlines) return answer;
  const map = viewer.mapSize();
  return { ...answer, boxes: answer.boxes.map((box) => withOutline(box, outlines, map)) };
}

function create({ viewer, shapes, gameData, startOutlines = null }) {
  const keep = keepsThem();
  let seen = readStartAnswer(null);
  let stopped = false;
  const started = () => viewer.playback.frame > 0;
  let timer = null;
  let slowed = false;
  const poll = async () => {
    if (stopped) return;
    if (started()) {
      seen = { ...seen, placing: false };
      if (!keep) return end();
      if (!slowed) {
        slowed = true;
        clearInterval(timer);
        timer = setInterval(poll, KEPT_POLL_MS);
      }
    }
    const answer = readStartAnswer(await gameData.query("startboxes").catch(() => null));
    seen = outlined(answer, startOutlines, viewer);
    shapes.set("start-boxes", startShapes(seen));
  };
  function end() {
    clearInterval(timer);
    shapes.clear("start-boxes");
  }
  poll();
  timer = setInterval(poll, POLL_MS);
  return {
    report: () => seen,
    stop() {
      stopped = true;
      end();
    },
  };
}

export const startBoxes = feature({
  id: "start-boxes",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
