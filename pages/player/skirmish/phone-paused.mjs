// Says on a phone that the game is paused, and resumes it: the menu's row for it is out of sight.

import { element } from "../../ui/dom.mjs";

const LOOK_MS = 250;

// Before its first frame a game waits to start, which is no pause.
export const showsPaused = ({ playback, units }) => playback.paused && units.frame > 0;

export function mountPhonePaused(root, { viewer, resume }, env = globalThis) {
  const button = element("button", {
    type: "button",
    className: "phone-paused",
    textContent: "Paused · Tap to resume",
    onclick: resume,
    hidden: true,
  });
  root.append(button);
  const timer = env.setInterval(() => {
    button.hidden = !showsPaused(viewer);
  }, LOOK_MS);
  return {
    stop() {
      env.clearInterval(timer);
      button.remove();
    },
  };
}
