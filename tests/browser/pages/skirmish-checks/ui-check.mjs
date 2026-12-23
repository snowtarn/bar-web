// The skirmish's check of BAR's admitted panels (uicheck=1), driven through the page's own input
// path (DOM key and pointer events the feature host hears):
//   before     what the grid menu shows before anything is selected
//   categories each of Grid's category keys opens a category (a new draw list), Escape leaves it
//              (and the panel takes it: the selection stays)
//   gridTip    the pointer resting on a grid menu picture shows BAR's tooltip with the building's
//              name (S10)
//   choose     a click on a unit picture chooses a building (the engine GUI's command, negative),
//              and Escape drops it again
//   orders     the order menu's Move: hovering it redraws the menu, a click chooses the engine
//              GUI's Move, which the page takes; a click on the ground gives it and the GUI
//              drops it
//   topBar     the top bar is drawn (its text at the top)
//   info       the info panel names the selected commander
//   tooltip    the pointer resting on the order menu's Move shows BAR's tooltip (new text)
//   deselect   with nothing selected again, whether the menu hides (the commander is stopped first)
//   hover      with nothing selected, the pointer on the commander: the info panel names it
//              (LuaUI's trace at the pointer is the page's pick)
//   keyHelp    the top bar buttons' Keys opens BAR's key help (in a game without that button:
//              the settings window's "Keybinds", which shows it as a page), the wheel over it
//              scrolls its list (a new draw list), Escape closes it
//   settings   the top bar buttons' Settings opens BAR's settings window, its Audio tab lists the
//              master volume, Escape closes it
//   idle       the idle builders bar shows the idle commander; a click on it selects it
//   groups     Ctrl+1 puts the commander in group 1: the unit groups bar shows it
//   chat       Enter opens BAR's chat input, typed keys reach it as text, Enter sends it through
//              the engine (to allies, BAR's default): BAR's chat panel shows the line the engine
//              echoes, and the input is closed again
//   mission    in a scenario: BAR's mission info is open at the start, Escape closes it, the
//              top bar buttons' Mission opens it again
//   guard      no gl call was refused to an admitted panel and no draw went over budget
// The check fails when the guard has a problem: an admitted panel then needs more of gl than the
// recorder's 2D subset, or more time or bytes than its admission allows.

import { PLAYER_TEAM } from "../../../../pages/player/skirmish/setup.mjs";
import { CommandId } from "../../../../renderer/ts/scene/dist/index.js";

const WAIT_MS = 10000;
const COMMANDER = "Commander"; // the info panel's text for a commander (its description)
const SETTLE_FRAMES = 60;
// Grid's category keys (BAR's grid keymap: economy, combat, utility, production).
export const CATEGORY_KEYS = [
  ["z", "KeyZ"],
  ["x", "KeyX"],
  ["c", "KeyC"],
  ["v", "KeyV"],
];

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
// Waits until `value()` has stayed the same for 10 frames (at most 300).
async function settled(value) {
  let last = value();
  for (let same = 0, n = 0; same < 10 && n < 300; n++) {
    await nextFrame();
    const now = value();
    same = now === last ? same + 1 : 0;
    last = now;
  }
}

const frames = async (n) => {
  for (let i = 0; i < n; i++) await nextFrame();
};

async function until(condition, timeoutMs = WAIT_MS) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await nextFrame();
  }
  return Math.round(performance.now() - started);
}

function press(key, code, modifiers = {}) {
  const init = { key, code, bubbles: true, cancelable: true, ...modifiers };
  globalThis.dispatchEvent(new KeyboardEvent("keydown", init));
  globalThis.dispatchEvent(new KeyboardEvent("keyup", init));
}

// Pointer events at a point (CSS pixels from the canvas's top left).
function pointerAt(canvas, [x, y]) {
  const box = canvas.getBoundingClientRect();
  return { clientX: box.left + x, clientY: box.top + y, button: 0, pointerId: 1, bubbles: true };
}

function clickPoint(canvas, point) {
  canvas.dispatchEvent(new PointerEvent("pointerdown", pointerAt(canvas, point)));
  canvas.dispatchEvent(new PointerEvent("pointerup", pointerAt(canvas, point)));
}

// A left click at `rect`'s centre.
const clickAt = (canvas, rect) =>
  clickPoint(canvas, [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2]);

// Ms until a draw list made after the panels took the lines `act` sent (the top bar animates: a
// new list alone may be from before).
async function newList(barui, act) {
  act();
  const sent = barui.report().inputLines;
  const takenMs = await until(() => (barui.report().uiStatus?.inputTaken ?? 0) >= sent);
  if (takenMs === null) return null;
  const lists = barui.report().lists;
  const listMs = await until(() => barui.report().lists > lists);
  return listMs === null ? null : takenMs + listMs;
}

const GRID = "gui_gridmenu.lua";
const INFO = "gui_info.lua";
const TOP_BAR = "gui_top_bar.lua";
const TOOLTIP = "gui_tooltip.lua";
const BUTTONS = "gui_top_bar_buttons.lua";
const KEY_HELP = "gui_keybind_info.lua";
const IDLE = "gui_idle_builders.lua";
const GROUPS = "gui_unitgroups.lua";
const MISSION = "gui_mission_info.lua";
const OPTIONS = "gui_options.lua";
const CHAT = "gui_chat.lua";

// The grid menu's unit pictures (the info panel draws a builder's options too).
const unitPictures = (barui) =>
  barui.pictures().filter((p) => p.panel === GRID && /^unitpics\//i.test(p.texture));
const labelsOfPanel = (barui, panel) => barui.labels().filter((l) => l.panel === panel);
const activeCommand = (barui) => barui.report().uiStatus?.activeCommand ?? 0;

async function checkCategories(barui) {
  const result = {};
  for (const [key, code] of CATEGORY_KEYS) {
    const opened = await newList(barui, () => press(key, code));
    const pictures = unitPictures(barui).length;
    const left = await newList(barui, () => press("Escape", "Escape"));
    result[key] = { openedMs: opened, pictures, leftMs: left, ok: opened !== null };
  }
  return result;
}

// Extractors' pictures (BAR's unitpics names: armmex, armmoho, cormex, legmext15, ...).
const EXTRACTOR = /mex|moho/i;

// A picture to choose a building by: not the first (opening a category may choose it already:
// BAR's grid menu's "auto select first") and not an extractor (a click on a chosen extractor
// chooses BAR's area mex, and which picture comes first varies).
export const choosable = (pictures) => pictures.slice(1).find((p) => !EXTRACTOR.test(p.texture));

// The pointer resting on a grid picture (the commander selected): BAR's tooltip names it.
async function checkGridTip(barui, canvas) {
  const picture = unitPictures(barui)[0];
  if (!picture) return { ok: false, error: "no unit picture" };
  await newList(barui, () => pointerMove(canvas, groundPoint(canvas)));
  const [left, top, right, bottom] = picture.rect;
  pointerMove(canvas, [(left + right) / 2, (top + bottom) / 2]);
  const shownMs = await until(() => tooltipTexts(barui.labels()).length > 0);
  const texts = tooltipTexts(barui.labels()).slice(0, 2);
  pointerMove(canvas, groundPoint(canvas));
  return { picture: picture.texture, shownMs, texts, ok: shownMs !== null };
}

async function checkChoose(barui, canvas) {
  await newList(barui, () => press("z", "KeyZ"));
  const picture = choosable(unitPictures(barui));
  if (!picture) return { ok: false, error: "no unit picture to click" };
  const before = activeCommand(barui);
  clickAt(canvas, picture.rect);
  const chosenMs = await until(() => activeCommand(barui) < 0 && activeCommand(barui) !== before);
  const chosen = activeCommand(barui);
  press("Escape", "Escape");
  const droppedMs = await until(() => activeCommand(barui) === 0);
  return {
    picture: picture.texture,
    chosen,
    chosenMs,
    droppedMs,
    ok: chosenMs !== null && droppedMs !== null,
  };
}

// The panels' label whose text is `text`, if they show one.
export const labelOf = (labels, text) => labels.find((l) => l.text.trim() === text) ?? null;

// `select` selects the commander first (the steps before may have changed the selection).
async function checkOrderMenu(barui, canvas, orders, select) {
  await newList(barui, select);
  const shownMs = await until(() => labelOf(barui.labels(), "Move") !== null);
  const move = labelOf(barui.labels(), "Move");
  if (!move) return { ok: false, error: "no Move in the order menu" };
  const hoverMs = await newList(barui, () =>
    canvas.dispatchEvent(new PointerEvent("pointermove", pointerAt(canvas, move.at))),
  );
  clickPoint(canvas, move.at);
  const chosenMs = await until(
    () => activeCommand(barui) === CommandId.Move && orders.chosenCommand() === CommandId.Move,
  );
  const given = orders.sent.orders;
  clickPoint(canvas, [canvas.clientWidth / 2 + 120, canvas.clientHeight / 2]);
  const givenMs = await until(() => orders.sent.orders > given);
  const droppedMs = await until(() => activeCommand(barui) === 0);
  const ok = chosenMs !== null && givenMs !== null && droppedMs !== null;
  const chosen = { gui: activeCommand(barui), page: orders.chosenCommand() }; // after the steps
  return { shownMs, hoverMs, chosenMs, givenMs, droppedMs, chosen, ok };
}

function checkTopBar(barui) {
  const top = labelsOfPanel(barui, TOP_BAR);
  return { labels: top.map((l) => l.text).slice(0, 12), ok: top.length > 0 };
}

// A point on the ground, away from the commander and the panels.
const groundPoint = (canvas) => [canvas.clientWidth * 0.8, canvas.clientHeight * 0.3];

const pointerMove = (canvas, point) =>
  canvas.dispatchEvent(new PointerEvent("pointermove", pointerAt(canvas, point)));

// The info panel's label `text`, if it shows one.
const infoLabel = (barui, text) => labelOf(labelsOfPanel(barui, INFO), text);

// Ms until the info panel shows a label `text`, or null.
const infoShown = (barui, text) => until(() => infoLabel(barui, text) !== null);

// The tooltip's texts, each once (blank ones left out).
export const tooltipTexts = (labels) => [
  ...new Set(labels.filter((l) => l.panel === TOOLTIP && l.text.trim()).map((l) => l.text)),
];

// The pointer resting on the order menu's Move (the commander selected): BAR's tooltip shows.
async function checkTooltip(barui, canvas) {
  const move = labelOf(barui.labels(), "Move");
  if (!move) return { ok: false, error: "no Move in the order menu" };
  await newList(barui, () => pointerMove(canvas, groundPoint(canvas)));
  const before = tooltipTexts(barui.labels()).length; // none on the ground
  pointerMove(canvas, move.at);
  const shownMs = await until(() => tooltipTexts(barui.labels()).length > 0);
  const texts = tooltipTexts(barui.labels()).slice(0, 4);
  return { before, shownMs, texts, ok: before === 0 && shownMs !== null };
}

// Where unit `id` is on the canvas (CSS pixels).
function unitPoint(viewer, id) {
  const [x, y, z] = viewer.units.position(id);
  const p = viewer.screenPoint(x, y + 10, z);
  return [p.x / viewer.pixelRatio, p.y / viewer.pixelRatio];
}

// Nothing selected and the pointer on the ground, then on the commander: the info panel names it
// only then.
async function checkHover(barui, canvas, viewer, id) {
  await newList(barui, () => pointerMove(canvas, groundPoint(canvas)));
  const onGround = infoLabel(barui, COMMANDER) !== null;
  pointerMove(canvas, unitPoint(viewer, id));
  const shownMs = await infoShown(barui, COMMANDER);
  return { onGround, shownMs, ok: !onGround && shownMs !== null };
}

// The top bar buttons' button `text` (the dialogs it opens have buttons of their own).
const buttonLabel = (barui, text) => labelOf(labelsOfPanel(barui, BUTTONS), text);

// Ms until panel `panel` shows a label (shown) or none (not shown), or null.
const labelsShown = (barui, panel, shown = true) =>
  until(() => labelsOfPanel(barui, panel).length > 0 === shown);

// Whether panel `panel` shows BAR's key help, known by the button that adds a binding.
export const showsKeyHelp = (labels, panel) =>
  labelOf(
    labels.filter((l) => l.panel === panel),
    "Add Keybind",
  ) !== null;

// Clicks the way to the key help and returns the panel that is to draw it, or null without one.
// The way is the top bar's Keys button, whose window is the key help's own. A game of BAR's
// without the button draws the help as a page of the settings window, behind its "Keybinds".
// A game with the button opens its own window from there too, so a missing button fails on it.
async function openKeyHelp(barui, canvas) {
  const keys = buttonLabel(barui, "Keys");
  if (keys) {
    clickPoint(canvas, keys.at);
    return KEY_HELP;
  }
  const settings = buttonLabel(barui, "Settings");
  if (!settings) return null;
  clickPoint(canvas, settings.at);
  await labelsShown(barui, OPTIONS);
  const entry = labelOf(labelsOfPanel(barui, OPTIONS), "Keybinds");
  if (!entry) return null;
  clickPoint(canvas, entry.at);
  return OPTIONS;
}

// The key help opens; the wheel scrolls it; Escape closes it.
async function checkKeyHelp(barui, canvas) {
  const panel = await openKeyHelp(barui, canvas);
  if (!panel) return { ok: false, error: "no way to the key help" };
  const openedMs = await until(() => showsKeyHelp(barui.labels(), panel));
  const middle = [canvas.clientWidth / 2, canvas.clientHeight / 2];
  const scrolledMs = await newList(barui, () =>
    canvas.dispatchEvent(new WheelEvent("wheel", { ...pointerAt(canvas, middle), deltaY: 300 })),
  );
  press("Escape", "Escape");
  const closedMs = await labelsShown(barui, panel, false);
  const ok = openedMs !== null && scrolledMs !== null && closedMs !== null;
  return { panel, openedMs, scrolledMs, closedMs, ok };
}

// Settings opens BAR's settings window; its Audio tab shows the master volume; Escape closes it.
async function checkSettings(barui, canvas) {
  const settings = buttonLabel(barui, "Settings");
  if (!settings) return { ok: false, error: "no Settings button" };
  clickPoint(canvas, settings.at);
  const openedMs = await labelsShown(barui, OPTIONS);
  const audio = labelOf(labelsOfPanel(barui, OPTIONS), "Audio");
  if (!audio) return { openedMs, ok: false, error: "no Audio tab" };
  clickPoint(canvas, audio.at);
  const volumeMs = await until(() => labelOf(labelsOfPanel(barui, OPTIONS), "Volume  master"));
  press("Escape", "Escape");
  const closedMs = await labelsShown(barui, OPTIONS, false);
  return {
    openedMs,
    volumeMs,
    closedMs,
    ok: [openedMs, volumeMs, closedMs].every((ms) => ms !== null),
  };
}

// The unit pictures panel `panel` draws.
const panelUnits = (barui, panel) =>
  barui.pictures().filter((p) => p.panel === panel && /^unitpics\//i.test(p.texture));

// Stops the commander, which the order menu's step gave a move: the steps after need it standing
// still, under the resting pointer and idle.
async function stopCommander({ viewer, hud, channel }, id) {
  hud.select([id]);
  // The order goes to the engine's selection: wait for it there, not only on the page.
  await until(() => channel.engineSelection()?.includes(id));
  channel.order(CommandId.Stop, []);
  return standsStill(viewer.units, id);
}

const STILL_FRAMES = 15;

// Ms until unit `id` has not moved for STILL_FRAMES of the game, or null.
function standsStill(units, id) {
  let since = units.frame;
  let place = "";
  return until(() => {
    const now = Array.from(units.position(id)).map(Math.round).join();
    if (now !== place) [place, since] = [now, units.frame];
    return units.frame >= since + STILL_FRAMES;
  });
}

// The stopped commander, nothing selected: it is in the idle builders bar, and a click on it
// there selects it.
async function checkIdle(barui, canvas, viewer, id) {
  const shownMs = await until(() => panelUnits(barui, IDLE).length > 0, 3 * WAIT_MS);
  if (shownMs === null) return { ok: false, error: "no idle builder shown" };
  await settled(() => JSON.stringify(panelUnits(barui, IDLE)[0]?.rect)); // the bar moves down
  clickAt(canvas, panelUnits(barui, IDLE)[0].rect);
  const selectedMs = await until(() => viewer.selection.includes(id));
  return { shownMs, selectedMs, ok: selectedMs !== null };
}

// The commander selected, Ctrl+1 makes group 1: the unit groups bar shows it. Control is held
// over a few frames, as a player holds it, so that the engine sees it down at the digit.
async function checkGroups(barui) {
  const before = panelUnits(barui, GROUPS).length; // no group yet
  const control = { key: "Control", code: "ControlLeft", bubbles: true, ctrlKey: true };
  globalThis.dispatchEvent(new KeyboardEvent("keydown", control));
  await frames(3);
  press("1", "Digit1", { ctrlKey: true });
  await frames(3);
  globalThis.dispatchEvent(new KeyboardEvent("keyup", { ...control, ctrlKey: false }));
  const shownMs = await until(() => panelUnits(barui, GROUPS).length > 0);
  return { before, shownMs, ok: before === 0 && shownMs !== null };
}

// In a scenario: the mission info is open at the start, Escape closes it, Mission opens it.
// The DOM code of a lower-case letter or a space (what the page's key path names a key by).
const codeOf = (c) => (c === " " ? "Space" : `Key${c.toUpperCase()}`);
const CHAT_TEXT = "chat check";

// One key a frame, as a player types: pressed at once, the text fills the command ring and the
// Enter after it is lost.
async function typeText(text) {
  for (const c of text) {
    press(c, codeOf(c));
    await nextFrame();
  }
}

// Enter, the text, Enter: BAR's chat sends it; the line the engine echoes shows in its panel.
async function checkChat(barui) {
  press("Enter", "Enter");
  const openedMs = await until(() => barui.typing());
  await typeText(CHAT_TEXT);
  press("Enter", "Enter");
  const closedMs = await until(() => !barui.typing());
  const echoedMs = await until(() =>
    labelsOfPanel(barui, CHAT).some((l) => l.text.includes(CHAT_TEXT)),
  );
  const ok = openedMs !== null && echoedMs !== null && closedMs !== null;
  const shown = labelsOfPanel(barui, CHAT).map((l) => l.text);
  return { openedMs, echoedMs, closedMs, ok, ...(ok ? {} : { shown }) };
}

async function checkMission(barui, canvas) {
  const openAtStart = labelsOfPanel(barui, MISSION).length > 0;
  press("Escape", "Escape");
  const closedMs = await labelsShown(barui, MISSION, false);
  const mission = buttonLabel(barui, "Mission");
  if (!mission) return { openAtStart, closedMs, ok: false, error: "no Mission button" };
  clickPoint(canvas, mission.at);
  const reopenedMs = await labelsShown(barui, MISSION);
  press("Escape", "Escape");
  await labelsShown(barui, MISSION, false);
  const ok = openAtStart && closedMs !== null && reopenedMs !== null;
  return { openAtStart, closedMs, reopenedMs, ok };
}

export function guardResult(report) {
  return {
    panels: report.panels,
    refused: report.refused,
    problems: report.problems,
    ok: report.problems.length === 0,
  };
}

// `scenario`: the game is a scenario (BAR's mission info is then open at the start).
export async function checkUi({ viewer, hud, host, canvas, channel, scenario = false }) {
  const barui = host.part("barui");
  if (!barui?.pictures) return { ok: false, error: "no admitted panels" };
  const own = () => viewer.units.ids().find((id) => viewer.units.team(id) === PLAYER_TEAM);
  await until(() => own() !== undefined && barui.report().lists > 0, 4 * WAIT_MS);
  const from = viewer.units.frame;
  await until(() => viewer.units.frame >= from + SETTLE_FRAMES);
  const before = { selected: viewer.selection.length, pictures: unitPictures(barui).length };
  const mission = scenario ? await checkMission(barui, canvas) : null;
  hud.select([own()]);
  const shownMs = await until(() => unitPictures(barui).length > 0);
  const categories = await checkCategories(barui);
  const keptSelection = viewer.selection.length > 0; // the panels took Escape, not the page
  const gridTip = await checkGridTip(barui, canvas);
  const choose = await checkChoose(barui, canvas);
  const orders = await checkOrderMenu(barui, canvas, host.part("orders"), () =>
    hud.select([own()]),
  );
  const topBar = checkTopBar(barui);
  const infoMs = await infoShown(barui, COMMANDER);
  const info = { shownMs: infoMs, ok: infoMs !== null };
  const tooltip = await checkTooltip(barui, canvas);
  const stoppedMs = await stopCommander({ viewer, hud, channel }, own());
  hud.select([]);
  const deselect = { stoppedMs, hiddenMs: await until(() => unitPictures(barui).length === 0) };
  const hover = await checkHover(barui, canvas, viewer, own());
  const idle = await checkIdle(barui, canvas, viewer, own());
  const groups = await checkGroups(barui);
  const keyHelp = await checkKeyHelp(barui, canvas);
  const settings = await checkSettings(barui, canvas);
  const chat = await checkChat(barui);
  const guard = guardResult(barui.report());
  const ok =
    shownMs !== null &&
    Object.values(categories).every((c) => c.ok) &&
    keptSelection &&
    gridTip.ok &&
    choose.ok &&
    orders.ok &&
    topBar.ok &&
    info.ok &&
    tooltip.ok &&
    hover.ok &&
    keyHelp.ok &&
    settings.ok &&
    idle.ok &&
    groups.ok &&
    chat.ok &&
    (mission?.ok ?? true) &&
    guard.ok;
  return {
    before,
    shownMs,
    categories,
    keptSelection,
    gridTip,
    choose,
    orders,
    topBar,
    info,
    tooltip,
    deselect,
    hover,
    keyHelp,
    settings,
    idle,
    groups,
    chat,
    mission,
    guard,
    ok,
  };
}
