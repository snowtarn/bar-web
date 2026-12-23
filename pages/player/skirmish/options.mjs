// The skirmish page's address options, for tests and measurements. Without any, the page plays
// the fixed setup until the game ends.
//   manifest=PATH   the engine's files, on the page's own origin
//   source=S        where the game and map come from (replay/source-param.mjs)
//   uistats=1       show the admitted panels' costs and the guard's problems
//   uiprofile=1     time widget call-ins and engine timers for scripts (barui/lua/profile.lua)
//   memory=1        count allocations and sample memory once a second (memory/memory-watch.mjs)
//   uipanels=A,B    admit only these panels by file name, `none` for the bridge alone
//   background=M    background model fetch order: needed (default) or plan
//   workers=N       the engine's threads
//   renderer=R      webgpu, webgl2 or auto
//   speed=N         game speed once it runs, so an idle player's loss comes in seconds
//   ordercheck=1    select the commander and right-click near it (viewer/skirmish-check.mjs)
//   actioncheck=1   press Grid's keys and right-click an enemy unit and its wreck
//   datacheck=1     check the load, range rings and a metal spot dimmed by an extractor
//   coveragecheck=1 check the minimap's sensor cover, start boxes and marks, with startboxes=always
//   placecheck=1    place the start by click and Ready, even with autoready=1
//   autoready=1     start at once where BAR's spawn gadget guesses, as the checks do
//   uicheck=1       drive the grid menu, order menu, top bar, info panel and a tooltip
//   keycheck=1      time keys, a right click and a pointer move to their effect
//   barbcheck=1     play frames=N and expect every opponent to be BARb and to have built
//   chatcheck=1     say a line and expect it back in the log and on screen
//   stop=checked    with any check: report once the checks are done, not at the game's end
//   deadline=S      report after S seconds
//   frames=N        report after N frames, fail if not started 3 minutes after the first picture.
//                   A check asked for runs instead (barbcheck=1 plays the N frames itself).
// With start=1 a check also passes autoready=1. The checks live in
// tests/browser/pages/skirmish-checks/ and give units with the engine's cheats.

import { rendererSetting } from "../../../renderer/ts/scene/dist/index.js";
import { workersFromParams } from "../replay/workers.mjs";
import { rendererStart } from "../ui/settings.mjs";

function whole(text) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new Error(`not a whole number: ${text}`);
  return value;
}

const wholeOr = (params, name, fallback) => (params.has(name) ? whole(params.get(name)) : fallback);

export function skirmishOptions(params, storage) {
  const rendererChoice = rendererStart(params, storage);
  const options = {
    workers: workersFromParams(params, storage),
    background: params.get("background") ?? undefined,
    rendererChoice,
    renderer: rendererSetting(rendererChoice),
    speed: wholeOr(params, "speed", 0),
    orderCheck: params.get("ordercheck") === "1",
    actionCheck: params.get("actioncheck") === "1",
    dataCheck: params.get("datacheck") === "1",
    coverageCheck: params.get("coveragecheck") === "1",
    uiCheck: params.get("uicheck") === "1",
    keyCheck: params.get("keycheck") === "1",
    chatCheck: params.get("chatcheck") === "1",
    barbCheck: params.get("barbcheck") === "1",
    placeCheck: params.get("placecheck") === "1",
    uiStats: params.get("uistats") === "1",
    uiProfile: params.get("uiprofile") === "1",
    memory: params.get("memory") === "1",
    uiPanels: params.has("uipanels") ? params.get("uipanels").split(",") : null,
    stopWhenChecked: params.get("stop") === "checked",
    deadlineSeconds: wholeOr(params, "deadline", null),
    playFrames: wholeOr(params, "frames", 0),
  };
  const ready = params.get("autoready") === "1" || runsCheck(options);
  return { ...options, autoReady: ready && !options.placeCheck };
}

// Checks start at once and may stop when done.
export const runsCheck = (o) =>
  o.orderCheck ||
  o.actionCheck ||
  o.dataCheck ||
  o.coverageCheck ||
  o.uiCheck ||
  o.keyCheck ||
  o.chatCheck ||
  o.barbCheck ||
  o.placeCheck;
