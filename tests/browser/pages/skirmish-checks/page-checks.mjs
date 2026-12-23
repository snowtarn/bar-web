// The skirmish page's checks, which its address asks for (pages/player/skirmish/options.mjs).
// The page loads this module only when it runs one, so the checks stay out of a game's bundle.

import { checkOrder } from "../../../../pages/player/viewer/skirmish-check.mjs";
import { checkActions } from "./action-check.mjs";
import { checkBarb } from "./barb-check.mjs";
import { checkChat, shownTexts } from "./chat-check.mjs";
import { checkCoverage } from "./coverage-check.mjs";
import { checkData } from "./data-check.mjs";
import { checkKeys } from "./key-check.mjs";
import { checkUi } from "./ui-check.mjs";

export { checkPlace } from "./place-check.mjs";
export { framesPlayed } from "./start-check.mjs";

// The checks the options ask for, in order; each one's result goes on `run`. `chat`: the page's
// chat (play.mjs startPlay's).
export async function runChecks(run, { viewer, channel, options, canvas, chat }) {
  const { hud, play } = run;
  const { skirmish, host } = play;
  // before the checks that give units, which may give the opponent some
  if (options.barbCheck)
    run.barb = await checkBarb({
      ais: run.setup?.ais ?? [],
      frames: options.playFrames,
      units: viewer.units,
    });
  if (options.orderCheck) run.order = await checkOrder({ viewer, hud, skirmish, team: run.team });
  if (options.coverageCheck)
    run.coverage = await checkCoverage({ viewer, hud, skirmish, channel, host, canvas });
  if (options.dataCheck) run.data = await checkData({ viewer, hud, skirmish, channel, host });
  if (options.uiCheck)
    run.ui = await checkUi({ viewer, hud, host, canvas, channel, scenario: Boolean(run.scenario) });
  if (options.keyCheck)
    run.keys = await checkKeys({ viewer, skirmish, channel, ui: run.uiReader, canvas });
  if (options.chatCheck) run.chatCheck = await checkChat({ channel, chat, shown: shownOf(host) });
  if (options.actionCheck) run.actions = await checkActions({ viewer, hud, skirmish, channel });
}

// The chat lines shown: the phone's chat's, or BAR's chat panel's.
function shownOf(host) {
  return shownTexts({
    phoneLines: document.querySelector(".phone-chat-lines"),
    barui: host.part("barui"),
  });
}
