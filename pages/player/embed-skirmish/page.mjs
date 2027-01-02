// The skirmish in a frame of another website's page (docs/embedding.md): the picture first, and the
// game (game.mjs) after a press of Play or the page's `start`.

import { mountCreditLink } from "../../ui/credit-link.mjs";
import { commandQueue } from "../embed/command-queue.mjs";
import { OuterPage } from "../embed/outer-page.mjs";
import { switchOff } from "../embed/parts.mjs";
import { startsAtOnce } from "../skirmish/choices.mjs";
import { missingHere } from "./able.mjs";
import { choiceProblem, choicesOf, paramsOf } from "./choice.mjs";
import { mountPicture } from "./picture.mjs";
import { PARTS, PROTOCOL, TO_SKIRMISH } from "./protocol.mjs";

// A bundle of its own, loaded by the press alone.
const GAME = new URL("./game.mjs", import.meta.url).href;

const CREDIT = "BAR skirmish by bar.snowtarn.dev";

const params = new URLSearchParams(location.search);
const page = {
  canvas: document.querySelector("canvas"),
  status: document.getElementById("status"),
};
let choice = null; // the page's, as its `open` has it
let started = false;
let game = null; // once it is there
let outer = null;

const say = (type, fields = {}) => outer?.say(type, fields);
const queue = commandQueue(Object.keys(TO_SKIRMISH), say);

async function start(how) {
  if (started) return;
  started = true;
  picture?.loading();
  try {
    const { startGame } = await import(GAME);
    picture?.remove();
    game = startGame({ page, say, arrived: queue.arrived, ...how });
  } catch (error) {
    console.error(error);
    started = false;
    picture?.failed();
  }
}

// A game that the page chose starts with the press, else the visitor sets one up.
const play = () =>
  start({
    params: choice ? paramsOf(choice) : new URLSearchParams(),
    choices: choice && choicesOf(choice),
  });

function startAsked() {
  if (missing) return say("error", { kind: "here", text: `the game cannot run here: ${missing}` });
  return started ? game?.again() : play();
}

function opened(open) {
  const problem = choiceProblem(open);
  if (problem) say("error", { kind: "message", text: problem.slice(0, 200) });
  else if (paramsOf(open).size > 0) choice = open;
  if (!started) picture?.show(choice ?? {});
  queue.on.off({ type: "off", parts: open.off ?? [] });
  queue.on.state({ type: "state", topics: open.state ?? [] });
  switchOff(open.off ?? [], PARTS);
}

mountCreditLink(document.body, { text: CREDIT });
const missing = await missingHere(params);
// "Play again" opens this page anew, and its visitor has pressed Play before.
const atOnce = startsAtOnce(params) && !missing;
const picture = atOnce
  ? null
  : mountPicture(document.body, { newTab: missing !== null, onPlay: play });
// so that a reload of the page around shows the picture again
history.replaceState(history.state, "", location.pathname);

if (window.parent !== window) {
  outer = new OuterPage(
    { ...queue.on, start: startAsked },
    { hears: TO_SKIRMISH, greeting: { protocol: PROTOCOL, newTab: missing !== null } },
  );
  outer.meet().then(opened);
}
if (atOnce) start({ params, choices: null });
