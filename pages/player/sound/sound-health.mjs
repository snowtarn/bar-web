// What keeps the sound from being heard, so the page never stays silent without saying so.
// "no-events": a recording that lists sounds yet sends no Sound event for a minute.

export const NO_EVENTS_MS = 60_000;

export const PROBLEM_TEXT = {
  blocked: "The browser holds the sound back (tap to try again)",
  failing: "The sounds could not be loaded",
  "no-events": "No sound arrives from this recording",
};

export function soundProblem(s) {
  if (s.muted) return null;
  if (s.startTried && s.state !== "running") return "blocked";
  if (s.bank.failed > 0 && s.bank.loaded === 0) return "failing";
  if (s.expectsSound && s.events === 0 && s.playingMs >= NO_EVENTS_MS) return "no-events";
  return null;
}

// What two checks in a row found, else what was found before.
export function lasting() {
  let last = null;
  let found = null;
  return (now) => {
    if (now === last) found = now;
    last = now;
    return found;
  };
}
