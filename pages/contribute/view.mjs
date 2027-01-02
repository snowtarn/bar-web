// The page's elements (index.html) from the work's states (session.mjs). The words are in texts.mjs.

import { element } from "../ui/dom.mjs";
import { timeLeft, wholeShare } from "./progress.mjs";
import {
  FOR_GOOD,
  finishedText,
  gameText,
  STOPPED,
  stageText,
  timeText,
  totalsText,
  waitText,
} from "./texts.mjs";

const $ = (id) => document.getElementById(id);

function setText(id, text) {
  const e = $(id);
  if (e.textContent !== text) e.textContent = text;
}

function showWork({ kind, title, game = "", share = null, stage = "", left = "" }) {
  setText("work-kind", kind);
  setText("work-title", title);
  setText("work-game", game);
  $("work-bar").hidden = share === null;
  $("work-bar").value = share ?? 0;
  setText("work-stage", stage);
  setText("work-left", left);
}

// Shows a card with what stands in the way, or none for null.
export function showNotice(notice) {
  $("notice").hidden = !notice;
  if (!notice) return;
  $("notice").querySelector("h2").textContent = notice.title;
  $("notice").querySelector("p").textContent = notice.text;
}

export function showFinished(count) {
  setText("finished", finishedText(count));
}

export function showTotals(status) {
  $("totals").hidden = false;
  $("totals").replaceChildren(
    ...totalsText(status).map((textContent) => element("p", { textContent })),
  );
}

export const showSleepTip = () => {
  $("sleep-tip").hidden = false;
};

// Nothing to start here: only the card that says why, and the totals.
export function showRefusal(notice) {
  showToggle({ on: false });
  showNotice(notice);
  $("before").hidden = true;
  $("toggle").parentElement.hidden = true;
}

// `on`: at work, so that the button stops it.
export function showToggle({ on }) {
  const toggle = $("toggle");
  toggle.textContent = on ? "Stop" : "Start";
  toggle.classList.toggle("stop", on);
  toggle.disabled = false;
  $("before").hidden = on;
  $("work").hidden = !on;
}

const stoppedNotice = ({ reason, problem }) =>
  reason && { ...STOPPED[reason], ...(problem ? { text: problem } : {}) };

// What session.mjs tells as onState.
export function stateView({ now = Date.now } = {}) {
  let claim = null;
  let left = null;
  const working = ({ game, progress }) => {
    if (game.claim !== claim) left = timeLeft();
    claim = game.claim;
    showWork({
      kind: game.trial ? "Test game" : "Now recording",
      title: game.map,
      game: gameText(game),
      share: wholeShare(progress),
      stage: stageText(progress),
      left: timeText(left(progress, now())),
    });
  };
  const showWait = ({ state, until }) => {
    const { title, text } = waitText(state, until);
    showWork({ kind: "Waiting", title, game: text });
  };
  const show = {
    looking: () => showWork({ kind: "Starting", title: "Asking for a game" }),
    waiting: showWait,
    trouble: showWait,
    closed: showWait,
    working,
    stopped: (state) => {
      if (FOR_GOOD.has(state.reason)) return showRefusal(STOPPED[state.reason]);
      showToggle({ on: false });
      showNotice(stoppedNotice(state));
    },
  };
  return (state) => show[state.state](state);
}
