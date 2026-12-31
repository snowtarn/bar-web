// Asks before the tab closes on a running game. The browser keeps Ctrl+W, Ctrl+T and Ctrl+N for
// itself, and Ctrl+W selects units in BAR's keys, so a player's habit would end the game. The
// question is the browser's own, and it asks only a page the visitor has clicked or typed in.

import { noteLeaveQuestion } from "../../usage/track.mjs";

export const gameAtStake = ({ frame, finished, leaving }) => frame > 0 && !finished && !leaving;

// `atStake` is asked as the page is about to go. Returns the function that stops asking.
export function guardLeaving(atStake, target = globalThis) {
  const ask = (event) => {
    if (!atStake()) return;
    event.preventDefault();
    event.returnValue = true; // Chrome before 119 asks only for this
    noteLeaveQuestion();
  };
  target.addEventListener("beforeunload", ask);
  return () => target.removeEventListener("beforeunload", ask);
}
