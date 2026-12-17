// The lobby page's login to BAR's lobby as a state machine: "out", "logging-in" or "in".
// An event of an older attempt is stale: it changes nothing and its connection is dropped.
// A login never takes the page anywhere: a previous battle or room is offered, never joined.

const OUT = { name: "out" };

export const initialLogin = (reason) => (reason ? { ...OUT, reason } : OUT);

const current = (state, event) => state.name === "logging-in" && state.attempt === event.attempt;

// `drop`: the event's connection is to be closed.
export function loginStep(state, event) {
  switch (event.type) {
    case "start":
      return next({
        name: "logging-in",
        attempt: (state.attempt ?? 0) + 1,
        user: event.user,
        kept: event.kept === true,
      });
    case "wait":
      return current(state, event) ? next({ ...state, wait: event.seconds }) : stale(state);
    case "done":
      if (!current(state, event)) return stale(state);
      return next({ name: "in", attempt: state.attempt, user: state.user });
    case "failed":
      return current(state, event) ? next(initialLogin(event.reason), state) : stale(state);
    case "cancel":
      return state.name === "logging-in" ? next(OUT, state) : next(state);
    case "ended":
      return state.name === "in" ? next(initialLogin(event.reason), state) : next(state);
    case "logout":
      return next(OUT, state);
    default:
      throw new Error(`not a login event: ${event.type}`);
  }
}

// The attempt id stays counted across states, so that a late event of an old attempt is stale.
function next(state, before = state) {
  return { state: { ...state, attempt: state.attempt ?? before.attempt }, drop: false };
}

const stale = (state) => ({ state, drop: true });
