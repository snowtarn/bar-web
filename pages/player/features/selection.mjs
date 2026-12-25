// Selection feature: click picks a unit, drag boxes the player's own, Shift adds, Ctrl takes away
// (BAR selectbox_append, selectbox_deselect). The engine holds the selection orders go to: the
// renderer's changes are sent to it each frame, and its own changes come back to the renderer.

import { isDoubleClick, kindSelection } from "./double-click.mjs";
import { canvasPoint, isClick } from "./ground.mjs";
import { inputSettings } from "./input-settings.mjs";
import { feature } from "./manifest.mjs";

export function sameSelection(a, b) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export function selectionAfter(before, picked, { shiftKey = false, ctrlKey = false } = {}) {
  if (shiftKey) return [...new Set([...before, ...picked])];
  if (ctrlKey) return before.filter((id) => !picked.includes(id));
  return [...picked];
}

// The page may also show another team's unit, which the engine never selects.
export function engineChanged(engine, selection, own) {
  const mine = selection.filter(own).sort((a, b) => a - b);
  return !sameSelection(mine, engine);
}

export function boxStyle(from, to) {
  return {
    left: `${Math.min(from[0], to[0])}px`,
    top: `${Math.min(from[1], to[1])}px`,
    width: `${Math.abs(to[0] - from[0])}px`,
    height: `${Math.abs(to[1] - from[1])}px`,
  };
}

// CSS pixels: a drag this short that boxes no unit's middle is a click with a slip of the hand,
// and picks the unit it started or ended on.
const SHORT_DRAG = 12;

function unitAt(viewer, at) {
  const d = viewer.pixelRatio; // canvas pixels per CSS pixel
  return [viewer.pick(at[0] * d, at[1] * d)].filter((id) => id >= 0);
}

function unitsInBox(viewer, from, to, playerTeam) {
  const d = viewer.pixelRatio;
  const box = [from[0] * d, from[1] * d, to[0] * d, to[1] * d];
  return viewer.pickBox(box).filter((id) => viewer.units.team(id) === playerTeam);
}

function ownUnitAtEnds(viewer, from, to, playerTeam) {
  const own = (id) => viewer.units.team(id) === playerTeam;
  return [...unitAt(viewer, from), ...unitAt(viewer, to)].filter(own).slice(0, 1);
}

// A click picks any team's unit, to look at it; a box only the player's own.
export function picked(viewer, from, to, playerTeam) {
  if (isClick(from, to)) return unitAt(viewer, to);
  const boxed = unitsInBox(viewer, from, to, playerTeam);
  if (boxed.length > 0 || !isClick(from, to, Math.max(SHORT_DRAG, inputSettings.dragThreshold)))
    return boxed;
  return ownUnitAtEnds(viewer, from, to, playerTeam);
}

// Those drawn on the canvas, or all of them with Ctrl.
function candidates(viewer, canvas, own, keys) {
  if (keys.ctrlKey) return viewer.units.ids().filter(own);
  const d = viewer.pixelRatio;
  return viewer.pickBox([0, 0, canvas.clientWidth * d, canvas.clientHeight * d]).filter(own);
}

// Only once the engine has applied everything the page sent.
function engineSelectionToAdopt(channel, shown, own) {
  if (!channel.settled()) return null;
  const engine = channel.engineSelection();
  return engine && engineChanged(engine, shown, own) ? engine : null;
}

function followSelection(viewer, channel, sent, own) {
  let shown = [];
  let frame = 0;
  const follow = () => {
    const now = viewer.selection;
    if (!sameSelection(now, shown)) {
      shown = [...now];
      if (channel.select(shown)) sent.selections++;
      else sent.dropped++;
    } else {
      const engine = engineSelectionToAdopt(channel, shown, own);
      if (engine) {
        shown = engine;
        viewer.setSelection(engine);
        sent.adopted++;
      }
    }
    frame = requestAnimationFrame(follow);
  };
  frame = requestAnimationFrame(follow);
  return () => cancelAnimationFrame(frame);
}

// A click on a unit being built inside a factory picks the unit, as in the engine.
export function teachFactories(viewer, gameData) {
  gameData?.units
    .then((units) =>
      viewer.setFactories([...units.values()].filter((u) => u.factory).map((u) => u.id)),
    )
    .catch(() => {}); // game-data.mjs has kept and logged why
}

function create({ viewer, channel, canvas, root, mode, playerTeam, gameData }) {
  viewer.leftButtonPans = false;
  teachFactories(viewer, gameData);
  const box = Object.assign(document.createElement("div"), { id: "selection-box", hidden: true });
  root.append(box);
  // kept: picks of what is selected already; kinds: double clicks
  const sent = { selections: 0, kept: 0, dropped: 0, adopted: 0, kinds: 0 };
  const own = (id) => viewer.units.team(id) === playerTeam;
  const stopFollowing = followSelection(viewer, channel, sent, own);
  let from = null;
  let lastClick = null; // {unit, ms}: the last click's unit, for a double click
  const selectionFor = (to, e) => {
    const ids = picked(viewer, from, to, playerTeam);
    if (!isClick(from, to)) return selectionAfter(viewer.selection, ids, e);
    const unit = ids[0] ?? -1;
    const ms = e.timeStamp ?? performance.now();
    const double = isDoubleClick(lastClick, unit, ms) && own(unit);
    lastClick = { unit, ms };
    if (!double) return selectionAfter(viewer.selection, ids, e);
    lastClick = null; // a third click starts again
    sent.kinds++;
    const kindOf = (id) => viewer.units.def(id);
    return kindSelection(viewer.selection, unit, candidates(viewer, canvas, own, e), kindOf, e);
  };
  const end = (event) => {
    from = null;
    box.hidden = true;
    mode.send(event);
  };
  return {
    pointerDown(e) {
      // A box left over is dropped: the host has ended every earlier press by now.
      if (mode.state.kind === "drag") mode.send({ type: "cancel" });
      if (e.button !== 0 || e.pointerType === "touch" || mode.state.kind !== "idle") return false;
      from = canvasPoint(canvas, e); // the host keeps the pointer for the press (host.mjs)
      mode.send({ type: "drag-start", drag: "box" });
      return true;
    },
    pointerMove(e) {
      const to = canvasPoint(canvas, e);
      Object.assign(box.style, boxStyle(from, to));
      box.hidden = isClick(from, to);
    },
    pointerUp(e) {
      try {
        const chosen = selectionFor(canvasPoint(canvas, e), e);
        if (chosen.length > 0 && sameSelection(chosen, viewer.selection)) sent.kept++;
        viewer.setSelection(chosen);
      } finally {
        end({ type: "drag-end" });
      }
    },
    pointerCancel() {
      end({ type: "cancel" });
    },
    report: () => ({ ...sent }),
    stop() {
      stopFollowing();
      box.remove();
    },
  };
}

export const selection = feature({
  id: "selection",
  modes: ["skirmish", "scenario"],
  devices: ["desktop"],
  needs: ["selection"],
  parts: ["input"],
  priority: 10,
  create,
});
