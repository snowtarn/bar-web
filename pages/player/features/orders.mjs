// Orders feature: a right click gives the engine's default order for what is under the pointer,
// a left click gives the chosen command, as in BAR. The engine picks the order, the page only
// says what it clicked. Presses on the minimap do the same on the ground there.

import { CommandId, optionsOf, TargetKind } from "../../../renderer/ts/scene/dist/index.js";
import { canvasPoint, groundUnder, isClick } from "./ground.mjs";
import { feature } from "./manifest.mjs";

const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;

// BAR's own commands are named by their GUI description instead.
const COMMAND_NAMES = {
  [CommandId.Attack]: "attack",
  [CommandId.AreaAttack]: "area attack",
  [CommandId.Fight]: "fight",
  [CommandId.Patrol]: "patrol",
  [CommandId.Move]: "move",
  [CommandId.Guard]: "guard",
  [CommandId.Repair]: "repair",
  [CommandId.Reclaim]: "reclaim",
  [CommandId.Capture]: "capture",
  [CommandId.Resurrect]: "resurrect",
  [CommandId.Restore]: "restore",
  [CommandId.LoadUnits]: "load units",
  [CommandId.UnloadUnits]: "unload units",
  [CommandId.ManualFire]: "manual fire",
};

const ON_GROUND = new Set([
  CommandId.Move,
  CommandId.Fight,
  CommandId.Patrol,
  CommandId.AreaAttack,
  CommandId.Restore,
  CommandId.UnloadUnits,
]);

// Engine CMDTYPE_* values.
export const AREA_TYPES = new Set([11, 16, 19]); // ICON_AREA, UNIT_OR_AREA, UNIT_FEATURE_OR_AREA
const UNIT_TYPE = 12; // ICON_UNIT

// No hint on a touch screen: the project owner's decision.
const WORDS = {
  click: "click",
  drag: "drag an area",
  more: "Shift for more",
  cancel: "Esc to cancel",
};

function aimOf(commandId, description, words) {
  if (description && AREA_TYPES.has(description.type)) return words.drag;
  if (ON_GROUND.has(commandId)) return `${words.click} the ground`;
  if (COMMAND_NAMES[commandId] || description?.type === UNIT_TYPE) return `${words.click} a target`;
  return words.click;
}

// A negative command id is a building: its unit definition's id.
export function modeHint(state, description = null, touch = false) {
  if (state.kind !== "command" || touch) return "";
  if (state.commandId < 0)
    return `Build: ${WORDS.click} the ground · ${WORDS.more} · ${WORDS.cancel}`;
  const name = COMMAND_NAMES[state.commandId] ?? description?.name ?? "Command";
  const aim = aimOf(state.commandId, description, WORDS);
  return `${name[0].toUpperCase()}${name.slice(1)}: ${aim} · ${WORDS.more} · ${WORDS.cancel}`;
}

const HINT_BOTTOM = 24; // over the picture's lower edge, as in skirmish.css
const HINT_GAP = 6;

// How far up the hint stands to cover none of BAR's panels: `pictures` are theirs (barui.mjs
// picturesOf), `hint` its {left, right, height}, all in CSS pixels.
export function hintBottom(pictures, hint, viewHeight) {
  const beside = pictures
    .map(({ rect }) => rect)
    .filter(([left, , right]) => left < hint.right && right > hint.left)
    .sort((a, b) => b[3] - a[3]);
  let bottom = HINT_BOTTOM;
  for (const [, top, , low] of beside)
    if (low > viewHeight - bottom - hint.height && top < viewHeight - bottom)
      bottom = viewHeight - top + HINT_GAP;
  return bottom;
}

export function raiseOverPanels(hint, host, canvas) {
  const { left, right, height } = hint.getBoundingClientRect();
  const pictures = host?.part("barui")?.pictures?.() ?? [];
  hint.style.bottom = `${hintBottom(pictures, { left, right, height }, canvas.clientHeight)}px`;
}

// The GUI's {type, name} of each chosen command, asked of the data source once.
export function createCommandBook(request, onLearnt = () => {}) {
  const known = new Map();
  return {
    // commandId is undefined with nothing chosen, negative for a building.
    describe(commandId) {
      if (!request || !(commandId > 0) || known.has(commandId)) return known.get(commandId) ?? null;
      known.set(commandId, null);
      request(`command ${commandId}`)
        .then((text) => {
          const { type, name, title, radius } = JSON.parse(text);
          known.set(commandId, { type, name: title || name, ...(radius && { radius }) }); // as BAR's menu names it
          onLearnt(commandId);
        })
        .catch(() => known.delete(commandId)); // asked again when chosen again
      return null;
    },
  };
}

export function clickMeaning(state, button) {
  const chosen = state.kind === "command";
  if (button === LEFT_BUTTON) return chosen ? "give" : null;
  if (button === RIGHT_BUTTON) return chosen ? "cancel" : "default";
  return null;
}

export function clickTarget(unit, feature, ground) {
  if (unit >= 0) return { kind: TargetKind.Unit, id: unit, ground };
  if (feature >= 0) return { kind: TargetKind.Feature, id: feature, ground };
  return { kind: TargetKind.Ground, ground };
}

export function targetUnder(viewer, at, viewport) {
  const d = viewer.pixelRatio;
  const unit = viewer.pick(at[0] * d, at[1] * d);
  const feature = unit >= 0 ? -1 : viewer.pickFeature(at[0] * d, at[1] * d);
  const ground =
    groundUnder(viewer, at, viewport) ?? (unit >= 0 ? viewer.units.position(unit) : null);
  return ground ? clickTarget(unit, feature, ground) : null;
}

function create({ viewer, channel, canvas, root, host, mode, minimap = null, dataSource = null }) {
  viewer.rightButtonRotates = false; // the right button gives orders (BAR: alt + middle rotates)
  // builds: the orders that place a building. buildings: chosen to be placed. last: the last
  // click's target
  const sent = { orders: 0, builds: 0, buildings: 0, dropped: 0, minimap: 0, last: null };
  const hint = Object.assign(document.createElement("div"), { className: "command-hint" });
  root.append(hint);
  const touch = globalThis.matchMedia?.("(pointer: coarse)").matches === true;
  const showHint = (state) => {
    hint.textContent = modeHint(state, book.describe(state.commandId), touch);
    if (hint.textContent === "") return;
    raiseOverPanels(hint, host, canvas);
  };
  const book = createCommandBook(dataSource?.request ?? null, (id) => {
    if (mode.state.commandId === id) showHint(mode.state);
  });
  const send = (event) => {
    const state = mode.send(event);
    showHint(state);
    canvas.style.cursor = state.kind === "command" ? "crosshair" : "";
  };
  const counted = (given, target) => {
    if (given) {
      sent.orders++;
      sent.last = target;
    } else sent.dropped++;
    return given;
  };
  const viewport = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const clickOn = (commandId, target, options) => {
    if (!target) return false;
    const given =
      commandId === null
        ? channel.defaultClick(target, options)
        : channel.commandClick(commandId, target, options);
    if (given && commandId < 0) sent.builds++;
    return counted(given, target);
  };
  const clickWith = (meaning, targetOf, keys) => {
    if (meaning === "default") clickOn(null, targetOf(), optionsOf(keys, true));
    if (meaning === "cancel") send({ type: "cancel" });
    if (meaning === "give" && clickOn(mode.state.commandId, targetOf(), optionsOf(keys)))
      send({ type: "issued", queued: keys.shiftKey });
  };
  const click = (meaning, at, keys) =>
    clickWith(meaning, () => targetUnder(viewer, at, viewport()), keys);
  const minimapPress = (e, [x, z]) => {
    const meaning = clickMeaning(mode.state, e.button);
    if (meaning === null) return false;
    const ground = [x, viewer.groundHeight(x, z), z];
    clickWith(meaning, () => ({ kind: TargetKind.Ground, ground }), e);
    sent.minimap++;
    return true;
  };
  if (minimap) minimap.onPress = minimapPress;
  let down = null;
  return {
    pointerDown(e) {
      if (clickMeaning(mode.state, e.button) === null) return false;
      down = canvasPoint(canvas, e);
      return true;
    },
    pointerUp(e) {
      const at = canvasPoint(canvas, e);
      if (isClick(down, at)) click(clickMeaning(mode.state, e.button), at, e);
    },
    choose(commandId) {
      if (commandId < 0) sent.buildings++;
      send({ type: "choose-command", commandId });
    },
    giveAt: (at, keys) => click("give", at, keys),
    issued: (queued) => send({ type: "issued", queued }),
    chosenCommand: () => (mode.state.kind === "command" ? mode.state.commandId : null),
    describe: (commandId) => book.describe(commandId),
    drop: () => send({ type: "cancel" }),
    // For checks (skirmish-check.mjs).
    rightClickAt: (at, keys) => click("default", at, keys),
    sent,
    report: () => ({ ...sent }),
    stop() {
      hint.remove();
      if (minimap?.onPress === minimapPress) minimap.onPress = null;
    },
  };
}

export const orders = feature({
  id: "orders",
  modes: ["skirmish", "scenario"],
  devices: ["desktop"],
  needs: ["orders", "selection"],
  parts: ["input"],
  priority: 20,
  create,
});
