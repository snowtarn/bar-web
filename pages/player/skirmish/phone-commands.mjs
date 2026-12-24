// What the phone's right bar shows, as data: the selection's commands as large buttons, else the
// quick selections and control groups. Commands come from Spring.GetActiveCmdDescs.

const MODE = 5; // CMDTYPE_ICON_MODE: a command with states, a tap goes to the next
const NOW = new Set([0]); // CMDTYPE_ICON: a tap gives it at once (Stop, Wait, Self-destruct ...)
const FIRST = ["stop", "move", "attack", "fight", "patrol", "guard", "repair", "reclaim"];

// Commands whose title does not fit a button.
const SHORT = { manualfire: "D-Gun" };

export function buttonOf(command) {
  const base = {
    id: command.id,
    label: SHORT[command.action] ?? (command.title || `${command.id}`),
    disabled: !!command.disabled,
  };
  if (command.type === MODE) {
    const states = command.states ?? [];
    return {
      ...base,
      kind: "mode",
      label: states[command.state] ?? base.label,
      states: states.length,
      state: command.state,
    };
  }
  return { ...base, kind: NOW.has(command.type) ? "now" : "aim" };
}

// The main orders first in their usual order, then the rest as listed, the modes last.
function rank(command, index) {
  const first = FIRST.indexOf(command.action);
  if (first >= 0) return [0, first];
  return [command.type === MODE ? 2 : 1, index];
}

export function commandButtons(commands) {
  return commands
    .map((command, index) => ({ command, at: rank(command, index) }))
    .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1])
    .map(({ command }) => buttonOf(command));
}

export const QUICK = [
  { id: "idlebuilder", label: "Idle builder" },
  { id: "idle", label: "Idle units" },
  { id: "all", label: "All units" },
];

export const groupsHeld = (sizes) =>
  sizes.map((size, i) => ({ n: i + 1, size })).filter((g) => g.size > 0);

// A selection shows commands even before they arrive.
export function barModel({ selected, commands, groups }) {
  if (selected) return { kind: "commands", buttons: commandButtons(commands) };
  return { kind: "quick", quick: QUICK, groups: groupsHeld(groups) };
}

// Whether a scrolling element has more below what it shows.
export const moreBelow = ({ scrollHeight, scrollTop, clientHeight }) =>
  scrollHeight - scrollTop - clientHeight > 4;

export const modelKey = (model) => JSON.stringify(model);
