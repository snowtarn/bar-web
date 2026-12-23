// BAR selects the commander at the start, and a click on the ground lets go of it: BAR's build and
// order menus are gone, and nothing says how to get them back. This says it once, to a player who
// has never picked a unit on this device.

import { remember, stored } from "../../shared/settings-store.mjs";
import { feature } from "./manifest.mjs";
import { raiseOverPanels } from "./orders.mjs";
import { pollEvery } from "./polling.mjs";

export const PICK_HINT_KEY = "pick-hint";
export const PICK_HINT = "Click your commander to build";
export const WAIT_MS = 4000; // who knows how picks a unit before
const POLL_MS = 250;

/**
 * Asked again and again with the ids selected: whether the hint shows. `done` once the player has
 * picked a unit, in this game or an earlier one.
 */
export function pickHint(storage) {
  let given = null; // BAR's own selection at the start
  let emptySince = null;
  let done = stored(PICK_HINT_KEY, storage) !== null;
  const pickedByHand = (selected) => emptySince !== null || selected[0] !== given;
  const learnt = () => {
    done = true;
    remember(PICK_HINT_KEY, "done", storage);
  };
  return {
    get done() {
      return done;
    },
    shows(selected, now) {
      if (done) return false;
      if (selected.length > 0) {
        given ??= selected[0];
        if (pickedByHand(selected)) learnt();
        return false;
      }
      if (given === null) return false;
      emptySince ??= now;
      return now - emptySince >= WAIT_MS;
    },
  };
}

export function hasCommander({ units, unitDefs }, team) {
  return units.ids().some((id) => units.team(id) === team && unitDefs[units.def(id)]?.commander);
}

function create({ viewer, canvas, root, host, mode, playerTeam }) {
  const hint = Object.assign(document.createElement("div"), { className: "command-hint" });
  root.append(hint);
  const due = pickHint();
  const show = (on) => {
    hint.textContent = on ? PICK_HINT : "";
    if (on) raiseOverPanels(hint, host, canvas);
  };
  const stopPolling = pollEvery(POLL_MS, async () => {
    const shows = due.shows(viewer.selection, performance.now());
    show(shows && mode.state.kind === "idle" && hasCommander(viewer, playerTeam));
    return !due.done;
  });
  return {
    report: () => ({ done: due.done, shown: hint.textContent !== "" }),
    stop() {
      stopPolling();
      hint.remove();
    },
  };
}

const touch = () => globalThis.matchMedia?.("(pointer: coarse)").matches === true;

// Not on a touch screen, whose bar has buttons that select.
export const pickHintFeature = feature({
  id: "pick-hint",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["selection"],
  parts: ["overlay"],
  create: (context) => (touch() ? null : create(context)),
});
