// Reads the lobby state while the lobby page waits for a request to reach `goal`.
// A null state is a lobby that ended meanwhile: the login form already says why.

// Our own room's game is "armed" at its start, and "ready" when we go back into it.
const isThere = (phase, goal) => phase === goal || (goal === "armed" && phase === "ready");

export function stepOutcome(state, goal) {
  if (state === null) return "ended";
  if (isThere(state.phase, goal)) return "there";
  if (state.phase === "idle" && state.ended === "leave-requested") return "left";
  if (state.phase === "failed" || state.phase === "idle") return "failed";
  return "on";
}

// Where the page goes once the game frame closed. "wait": the lobby has not yet seen the game end.
export function afterGame(state) {
  if (state?.phase === "ready") return "wait";
  return state?.phase === "room" ? "room" : "list";
}
