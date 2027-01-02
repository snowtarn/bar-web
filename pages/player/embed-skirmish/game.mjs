// The game of the embedded skirmish, from the press of Play on: the setup card unless the page
// around chose the game, then the skirmish page's own game (skirmish/skirmish.mjs). It keeps no
// record of it, tells nobody of it, and leaves for no other page of the site.

import { archParam } from "../../ui/engine-support.mjs";
import { TopicTeller } from "../embed/topic-teller.mjs";
import { gameEngine } from "../skirmish/barb-engine.mjs";
import { choicesFrom, rememberChoices, startsAtOnce } from "../skirmish/choices.mjs";
import { gameFailure, wasm32Address, wasm32Reason } from "../skirmish/game-failure.mjs";
import { skirmishOptions } from "../skirmish/options.mjs";
import { chosenSetup, preparedStart } from "../skirmish/page-start.mjs";
import { needsBarb } from "../skirmish/setup.mjs";
import { askSetup } from "../skirmish/setup-card.mjs";
import { startSkirmish } from "../skirmish/skirmish.mjs";
import { PageProblem, refusalProblem, showPageProblem } from "../ui/page-problem.mjs";
import { requireEngine } from "../viewer/engine-problems.mjs";
import { againAddress } from "./choice.mjs";
import { commandsOn } from "./commands.mjs";
import { mountFullscreenButton } from "./fullscreen-button.mjs";
import { topicsOf } from "./state.mjs";

const WON = { won: true, lost: false }; // neither for a game that was left

// Not in the history: "Back" leads away from the page around, not through the frame's games.
const go = (address) => location.replace(address);

const askOn = (choices, card) => askSetup(document.body, choices, card);

async function setupOfGame(start, params, choices) {
  if (choices) return chosenSetup(start, params, { choices });
  const known = choicesFrom(params);
  if (startsAtOnce(params)) return chosenSetup(start, params, { choices: known });
  const chosen = await chosenSetup(start, params, { choices: known, ask: askOn });
  rememberChoices(chosen.choices);
  return chosen;
}

function connect(run, { say, arrived }) {
  const teller = new TopicTeller(topicsOf(run), say);
  arrived(commandsOn(run, teller));
  teller.start();
  say("opened");
}

const firstLine = (error) => `${error.message ?? error}`.split("\n")[0].slice(0, 200);

function showFailure(thrown, page, ways) {
  const error = refusalProblem(thrown);
  const card = error instanceof PageProblem;
  page.status.textContent = card || error.shown ? "" : `error: ${error.message}`;
  if (card) showPageProblem(error, ways);
  return { kind: error.kind ?? "failed", text: firstLine(error) };
}

/** Starts the game. `choices`: the game that the page around chose, null for the visitor's. */
export function startGame({ page, params, choices, say, arrived }) {
  let again = location.pathname; // the picture, until the game is known
  let ended = false;
  const end = (result) => {
    if (ended || result === "crash") return;
    ended = true;
    say("ended", { won: WON[result] ?? null });
  };
  const play = async () => {
    const options = skirmishOptions(params);
    const start = await preparedStart(params, options);
    const chosen = await setupOfGame(start, params, choices);
    const { setup } = chosen;
    const engine = gameEngine({ ...start, withBarb: needsBarb(setup) });
    await requireEngine(engine, { own: start.release });
    again = againAddress(location.pathname, chosen.choices);
    const result = await startSkirmish(engine, page, options, {
      ...start,
      setup,
      home: null,
      go,
      leavesFreely: true,
      record: { again, fresh: location.pathname, end },
      onPlaying: (run) => connect(run, { say, arrived }),
      onBegun: () => say("started"),
      worker: start.ahead?.take(),
      readEarly: start.earlyAhead.take,
    });
    if (!result.error) return;
    if (wasm32Reason(result, start.arch, archParam(params)))
      return go(wasm32Address(new URL(again, location.href).href));
    throw gameFailure(result);
  };
  mountFullscreenButton(document.body);
  play().catch((error) => say("error", showFailure(error, page, { reload: () => go(again) })));
  return { again: () => ended && go(again) };
}
