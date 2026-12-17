// Keeps the engine GUI's chosen command and the page's (orders.mjs) in step.
// Buildings have negative ids. `active` 0 and `chosen` null mean none.
// Actions: "choose" the page takes `active`, "cancel" the GUI drops its, "drop" the page drops its.

export const FOLLOW_START = { engine: 0, cancelled: 0 };

const buildings = (id) => id < 0;

function actionOf(state, active, chosen, follows) {
  if (follows(active) && active !== state.engine) return "choose";
  if (follows(active) && chosen !== active && state.cancelled !== active) return "cancel";
  if (active === 0 && chosen !== null && (chosen < 0 || chosen === state.engine)) return "drop";
  return null;
}

export function step(state, active, chosen, follows = buildings) {
  const action = actionOf(state, active, chosen, follows);
  const cancelled = action === "cancel" ? active : active !== state.engine ? 0 : state.cancelled;
  return { state: { engine: active, cancelled }, action };
}
