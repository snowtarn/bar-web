// The input mode, what a click does next: idle, command {commandId}, build {def}, or
// drag {drag, from}, whose end goes back to `from`. After an order with Shift the mode stays, as
// in BAR. An event a mode does not take leaves it as it is.

export const IDLE = Object.freeze({ kind: "idle" });

const chosen = (state) => state.kind === "command" || state.kind === "build";

function fromChoosing(state, event) {
  if (event.type === "choose-command") return { kind: "command", commandId: event.commandId };
  if (event.type === "choose-build") return { kind: "build", def: event.def };
  if (event.type === "drag-start") return { kind: "drag", drag: event.drag, from: state };
  if (event.type === "cancel") return IDLE;
  if (event.type === "issued" && chosen(state)) return event.queued ? state : IDLE;
  return state;
}

function fromDrag(state, event) {
  if (event.type === "drag-end") return state.from;
  if (event.type === "cancel") return IDLE;
  return state;
}

export function nextMode(state, event) {
  return state.kind === "drag" ? fromDrag(state, event) : fromChoosing(state, event);
}

export function createInputMode(onChange = () => {}) {
  let state = IDLE;
  return {
    get state() {
      return state;
    },
    send(event) {
      const next = nextMode(state, event);
      if (next !== state) {
        state = next;
        onChange(state);
      }
      return state;
    },
  };
}
