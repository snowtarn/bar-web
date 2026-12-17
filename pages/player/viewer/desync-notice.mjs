// A replay that went out of sync with the game it was recorded from (the worker's live check,
// replay/sync-check.mjs LiveSync), told once: a warning, shown until closed, with the game time
// it began at, and a usage event.

import { clock } from "../../ui/clock.mjs";
import { track } from "../../usage/track.mjs";

const PER_SECOND = 30;

export function desyncText(frame) {
  return `Out of sync with the recorded game since ${clock(frame, PER_SECOND)}: from there on, what you see may differ from what was played.`;
}

// Returns told(frame), to call with each frame the worker reports; `toasts()`: the page's toasts,
// or none yet (then the warning waits for the next report).
export function desyncNotice(toasts, trackEvent = track) {
  let told = false;
  return (frame) => {
    const shown = toasts();
    if (told || !shown) return;
    told = true;
    shown.show({ kind: "warning", text: desyncText(frame) });
    trackEvent("desync", { position: Math.round(frame / PER_SECOND) });
  };
}
