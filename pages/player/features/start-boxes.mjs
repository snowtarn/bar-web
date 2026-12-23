// Start boxes feature: the ally teams' boxes and start positions on the minimap before the game
// starts, asked of the engine four times a second. A replay's page opens after that, so it shows
// them for the game's first frames (`openingFrames`). `?startboxes=always` keeps them all game.

import { feature } from "./manifest.mjs";
import { pollEvery } from "./polling.mjs";
import { readStartAnswer, seenStarts, startShapes } from "./start-boxes-model.mjs";
import { withOutline } from "./start-placing-model.mjs";

const POLL_MS = 250;

const keepsThem = () =>
  new URLSearchParams(globalThis.location?.search).get("startboxes") === "always";

// Polygon outlines come from the setup's `startOutlines`.
function outlined(answer, outlines, viewer) {
  if (!outlines) return answer;
  const map = viewer.mapSize();
  return { ...answer, boxes: answer.boxes.map((box) => withOutline(box, outlines, map)) };
}

function create({ viewer, shapes, query, startOutlines = null, openingFrames = 0 }) {
  const keep = keepsThem();
  let seen = readStartAnswer(null);
  let stopped = false;
  const over = () => stopped || (viewer.playback.frame > openingFrames && !keep);
  const poll = async () => {
    if (over()) return end();
    if (viewer.playback.frame > 0) seen = { ...seen, placing: false };
    const answer = readStartAnswer(await query("startboxes").catch(() => null));
    if (over()) return end(); // the game started while the answer was on its way
    seen = outlined(answer, startOutlines, viewer);
    shapes.set("start-boxes", startShapes(seenStarts(seen, viewer.sight.allyTeam)));
    return true;
  };
  const stopPolling = pollEvery(POLL_MS, poll);
  function end() {
    stopped = true;
    seen = { ...seen, placing: false }; // else the card of start-placing.mjs stays and takes the clicks
    shapes.clear("start-boxes");
    return false;
  }
  return {
    report: () => seen,
    stop() {
      stopPolling();
      end();
    },
  };
}

export const startBoxes = feature({
  id: "start-boxes",
  modes: ["replay", "skirmish"],
  devices: ["desktop"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
