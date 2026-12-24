// A replay page's unhappy end: the page throws a PageProblem and showPageProblem puts the card
// over the picture (problem.mjs) with the ways on that fit. Offline, the page reloads by itself
// once the connection is back.

import { conversionsPath } from "../../shared/conversions.mjs";
import { AddressRefused } from "../../shared/own-address.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { ASKING, askConversion } from "../../ui/ask-conversion.mjs";
import { canTryAgain } from "../../ui/conversion-texts.mjs";
import { showProblem } from "../../ui/problem.mjs";
import { ACTIONS, PROBLEMS } from "../../ui/problems.mjs";
import { downloadProblem } from "../replay/told-failure.mjs";
import { homeAddress } from "./home-link.mjs";

// The page's scripts are bundled apart, so each has its own copy of the class: `instanceof`
// asks for this mark instead.
const MARK = Symbol.for("bar-web.page-problem");

export class PageProblem extends Error {
  // kind: a key of KINDS; detail: what the kind's text needs
  constructor(kind, { cause = null, detail = null } = {}) {
    super(`${kind}${cause ? `: ${cause?.message ?? cause}` : ""}`);
    this.name = "PageProblem";
    this.kind = kind;
    this.cause = cause;
    this.detail = detail;
    this[MARK] = true;
  }

  static [Symbol.hasInstance](value) {
    return value?.[MARK] === true;
  }
}

// "refused" for an address the site's rule refused (shared/own-address.mjs).
export function refusalProblem(error) {
  return error instanceof AddressRefused ? new PageProblem("refused", { cause: error }) : error;
}

// `anyway=1`: the page skips its device check, for a device refused that the visitor wants to try.
export const ANYWAY_PARAM = "anyway";

export const triedAnyway = (params) => params.has(ANYWAY_PARAM);

export function anywayAddress(href) {
  const url = new URL(href);
  url.searchParams.set(ANYWAY_PARAM, "1");
  return url.href;
}

// Why nothing could be drawn: a browser without Atomics fails before WebGPU or WebGL2 are
// asked for. SharedArrayBuffer is not looked at: the watch page is not cross-origin isolated,
// so no browser has it there.
export const drawingFailure = (scope = globalThis) =>
  scope.Atomics === undefined ? "browserLacks" : "noDrawing";

// The way on first in actions.
const KINDS = {
  offline: { say: () => PROBLEMS.offline("The replay"), actions: ["retry", "home"] },
  failed: { say: (p) => PROBLEMS.replayFailed(p.cause), actions: ["retry", "home"] },
  missing: { say: () => PROBLEMS.replayMissing(), actions: ["home"] },
  withdrawn: { say: () => PROBLEMS.replayWithdrawn(), actions: ["home"] },
  // on a site that converts replays on demand; detail: the replay's id
  unconverted: { say: () => PROBLEMS.replayUnconverted(), actions: ["convert", "home"] },
  unconvertible: { say: (p) => PROBLEMS.replayUnconvertible(p.detail), actions: ["home"] }, // detail: why
  // waited for until its request was given up; detail: the replay's id
  notConverted: { say: () => PROBLEMS.replayNotConverted(), actions: ["convert", "home"] },
  // asked for from the card, and not taken; detail: the Worker's answer
  convertAgain: { say: (p) => PROBLEMS.conversionRefused(p.detail), actions: ["convert", "home"] },
  convertRefused: { say: (p) => PROBLEMS.conversionRefused(p.detail), actions: ["home"] },
  refused: { say: () => PROBLEMS.linkRefused(), actions: ["home"] },
  noDrawing: { say: () => PROBLEMS.noDrawing(), actions: ["home"] },
  cannotDraw: { say: () => PROBLEMS.cannotDraw(), actions: ["retry", "recorded"] },
  browserLacks: { say: () => PROBLEMS.browserLacks(), actions: ["home"] },
  damaged: { say: () => PROBLEMS.damaged(), actions: ["retry", "home"] },
  gpuLost: { say: () => PROBLEMS.gpuLost(), actions: ["reload", "leave"] },
  graphicsLost: { say: () => PROBLEMS.graphicsLost(), actions: ["reload", "home"] },
  hostGpuLost: { say: () => PROBLEMS.hostGpuLost(), actions: ["leave"] },
  gameStopped: { say: (p) => PROBLEMS.gameStopped(firstLine(p.cause)), actions: ["play", "home"] },
  outOfMemory: { say: () => PROBLEMS.outOfMemory(), actions: ["play", "home"] },
  gameLost: { say: () => PROBLEMS.gameLost(), actions: ["play", "home"] },
  updated: { say: () => PROBLEMS.updated(), actions: ["reload"] },
  otherRelease: { say: () => PROBLEMS.otherRelease(), actions: ["reloadSite"] },
  engineMissing: { say: (p) => PROBLEMS.engineMissing(p.detail), actions: ["recorded", "anyway"] },
  skirmishMissing: {
    say: (p) => PROBLEMS.skirmishMissing(p.detail),
    actions: ["recorded", "anyway"],
  },
  filesRefused: { say: () => PROBLEMS.filesRefused(), actions: ["retry", "recorded"] },
  storageShort: { say: (p) => PROBLEMS.storageShort(p.detail), actions: ["retry", "recorded"] },
  // detail: the run's {error, reason}
  downloadFailed: { say: (p) => downloadProblem(p.detail), actions: ["retry", "recorded"] },
  engineOff: { say: () => PROBLEMS.engineOff(), actions: ["recorded"] },
  engineVersion: { say: (p) => PROBLEMS.engineVersion(p.detail), actions: ["recorded"] },
  engineFailed: {
    say: (p) => PROBLEMS.engineFailed(p.detail, `${p.cause?.message ?? p.cause}`),
    actions: ["retry", "recorded"],
  },
};

const CONVERTIBLE = new Set(["unconverted", "notConverted"]);

const firstLine = (cause) => `${cause?.message ?? cause ?? ""}`.split("\n")[0].trim();

/** What is wrong after the Worker's answer to a request; null: the replay is on its way. */
export function problemAfter(answer) {
  if (answer.state === "failed") return new PageProblem("unconvertible", { detail: answer.reason });
  if (!answer.error) return null;
  return new PageProblem(canTryAgain(answer) ? "convertAgain" : "convertRefused", {
    detail: answer,
  });
}

// "Submit it": the page opened again waits for the replay (watch/conversion-wait.mjs). Otherwise
// the card says why not.
function convertHere(root, { path, id, ways }) {
  return async ({ currentTarget: button }) => {
    button.disabled = true;
    button.textContent = ASKING;
    const problem = problemAfter(await askConversion(path, id));
    if (!problem) return ways.reload();
    showCard(root, problemFor(problem, ways)).querySelector(".button")?.focus();
  };
}

// home null: no link to the landing page. `leave`, a game's way back to its room ({label, run}),
// takes the place of the ways to other pages, which would open inside the room's frame.
export function problemFor(
  problem,
  { home, reload, reloadSite = reload, play = null, anyway = null, leave = null, convert = null },
) {
  const kind = KINDS[problem.kind];
  const action = {
    convert: convert ? { label: ACTIONS.convert, run: convert } : null,
    retry: { label: ACTIONS.retry, run: reload },
    reload: { label: ACTIONS.reload, run: reload },
    leave,
    reloadSite: { label: ACTIONS.reload, run: reloadSite },
    home: leave ?? (home ? { label: ACTIONS.home, href: home } : null),
    recorded: leave ?? (home ? { label: ACTIONS.recorded, href: home } : null),
    play: leave ?? (play ? { label: ACTIONS.play, href: play } : null),
    anyway: anyway ? { label: ACTIONS.anyway, href: anyway } : null,
  };
  const actions = new Set(kind.actions.map((a) => action[a]).filter(Boolean));
  return { ...kind.say(problem), actions: [...actions] };
}

function showCard(root, problem) {
  const card = showProblem(root, problem, { over: true });
  card.dataset.pageProblem = "";
  return card;
}

// The first problem of a load stays: a later one is mostly a consequence of it, and would
// hide what to do. Only page problems count, not the pages' other cards.
export function showFirst(root, problem) {
  const first = root.querySelector(".problem-card[data-page-problem]");
  return first ?? showCard(root, problem);
}

// `reload`: the page's own way to load again.
export async function showPageProblem(
  problem,
  { env = globalThis, leave = null, reload = () => env.location.reload() } = {},
) {
  const site = await readSite(env.location.href);
  const home = homeAddress(site, env.location.href);
  const reloadSite = () => (env.parent ?? env).location.reload(); // a framed game's whole page
  const play = env.location.pathname; // the engine pages' own address: the skirmish's is Play
  const anyway = anywayAddress(env.location.href);
  if (problem.kind === "offline") env.addEventListener("online", reload, { once: true });
  const ways = { home, reload, reloadSite, play, anyway, leave };
  const path = conversionsPath(site);
  if (path && CONVERTIBLE.has(problem.kind))
    ways.convert = convertHere(env.document.body, { path, id: problem.detail, ways });
  return showFirst(env.document.body, problemFor(problem, ways));
}
