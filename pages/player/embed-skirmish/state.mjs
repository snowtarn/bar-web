// What the page around is told of the game (protocol.mjs TOPICS): only what its player sees too.

import { resourcesOf, rounded } from "../embed/resources.mjs";
import { gameSeconds } from "../skirmish/usage-events.mjs";
import { cameraPose } from "../ui/move-camera.mjs";

function timeOf({ viewer, gameFrame }) {
  const { paused, wantedSpeed } = viewer.playback;
  return { seconds: gameSeconds(gameFrame()), speed: rounded(wantedSpeed || 1), paused };
}

// null while the engine writes the numbers
function economyOf({ viewer, team }) {
  const own = viewer.teamStates()?.teams.find((state) => state.team === team);
  return own ? resourcesOf(own) : null;
}

function viewOf({ viewer }) {
  const { x, z, distance, yaw, pitch } = cameraPose(viewer);
  return {
    x: rounded(x, 0),
    z: rounded(z, 0),
    distance: rounded(distance, 0),
    yaw: rounded(yaw),
    pitch: rounded(pitch),
  };
}

/** Each topic's reader, for a TopicTeller. `run`: the running game (skirmish/skirmish.mjs). */
export const topicsOf = (run) => ({
  time: () => timeOf(run),
  economy: () => economyOf(run),
  view: () => viewOf(run),
});
