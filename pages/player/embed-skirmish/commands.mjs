// What the page around may have done in the game, by what the game's own controls do. It may not
// give orders. A command that cannot be obeyed throws a Refused.

import { lookAt, within } from "../embed/camera-command.mjs";
import { Refused } from "../embed/command-queue.mjs";
import { partsOff, switchOff } from "../embed/parts.mjs";
import { playbackOf } from "../embed/playback-command.mjs";
import { PARTS, QUALITIES } from "./protocol.mjs";

const SPEED = { least: 0.5, most: 5 }; // as the speed control

function playbackOn(viewer, clock) {
  const now = () => ({
    speed: viewer.playback.wantedSpeed || 1,
    paused: viewer.playback.paused,
  });
  return playbackOf({ now, set: (wanted) => viewer.setPlayback(wanted) }, clock);
}

// The minimap is the renderer's: hiding its frame alone would leave it in the picture.
function showParts({ hud }, names) {
  switchOff(names, PARTS);
  hud.minimap.show(!partsOff(names, PARTS).includes("minimap"));
}

// BAR's own setting, which its settings window shows too.
function setQuality(channel, quality) {
  if (!QUALITIES.includes(quality)) throw new Refused(`there is no quality ${quality}`);
  channel.action([`option preset ${quality}`]);
}

/** The commands by their message's name. `run`: the running game, `teller`: its TopicTeller. */
export function commandsOn(run, teller, clock = undefined) {
  const { viewer, channel } = run;
  const playback = playbackOn(viewer, clock);
  return {
    off: ({ parts }) => showParts(run, parts),
    state: ({ topics }) => teller.follow(topics),
    play: () => playback({ paused: false }),
    pause: () => playback({ paused: true }),
    speed: ({ speed }) => playback({ speed: within(speed, SPEED) }),
    camera: (at) => lookAt(viewer, at),
    quality: ({ quality }) => setQuality(channel, quality),
  };
}
