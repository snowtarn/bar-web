// A replay page's unhappy end: the page throws a PageProblem and showPageProblem puts the card
// over the picture (problem.mjs) with the ways on that fit. Offline, the page reloads by itself
// once the connection is back.

import { AddressRefused } from "../../shared/own-address.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { showProblem } from "../../ui/problem.mjs";
import { ACTIONS, PROBLEMS } from "../../ui/problems.mjs";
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

// The way on first in actions.
const KINDS = {
  offline: { say: () => PROBLEMS.offline("The replay"), actions: ["retry", "home"] },
  failed: { say: (p) => PROBLEMS.replayFailed(p.cause), actions: ["retry", "home"] },
  missing: { say: () => PROBLEMS.replayMissing(), actions: ["home"] },
  refused: { say: () => PROBLEMS.linkRefused(), actions: ["home"] },
  noDrawing: { say: () => PROBLEMS.noDrawing(), actions: ["home"] },
  damaged: { say: () => PROBLEMS.damaged(), actions: ["retry", "home"] },
  gpuLost: { say: () => PROBLEMS.gpuLost(), actions: ["reload"] },
  gameStopped: { say: (p) => PROBLEMS.gameStopped(firstLine(p.cause)), actions: ["play", "home"] },
  outOfMemory: { say: () => PROBLEMS.outOfMemory(), actions: ["play", "home"] },
  updated: { say: () => PROBLEMS.updated(), actions: ["reload"] },
  engineMissing: { say: (p) => PROBLEMS.engineMissing(p.detail), actions: ["recorded", "anyway"] },
  skirmishMissing: {
    say: (p) => PROBLEMS.skirmishMissing(p.detail),
    actions: ["recorded", "anyway"],
  },
  engineOff: { say: () => PROBLEMS.engineOff(), actions: ["recorded"] },
  engineVersion: { say: (p) => PROBLEMS.engineVersion(p.detail), actions: ["recorded"] },
  engineFailed: {
    say: (p) => PROBLEMS.engineFailed(p.detail, `${p.cause?.message ?? p.cause}`),
    actions: ["retry", "recorded"],
  },
};

const firstLine = (cause) => `${cause?.message ?? cause ?? ""}`.split("\n")[0].trim();

// home null: no link to the landing page.
export function problemFor(problem, { home, reload, play = null, anyway = null }) {
  const kind = KINDS[problem.kind];
  const action = {
    retry: { label: ACTIONS.retry, run: reload },
    reload: { label: ACTIONS.reload, run: reload },
    home: home ? { label: ACTIONS.home, href: home } : null,
    recorded: home ? { label: ACTIONS.recorded, href: home } : null,
    play: play ? { label: ACTIONS.play, href: play } : null,
    anyway: anyway ? { label: ACTIONS.anyway, href: anyway } : null,
  };
  return { ...kind.say(problem), actions: kind.actions.map((a) => action[a]).filter(Boolean) };
}

export async function showPageProblem(problem, env = globalThis) {
  const home = homeAddress(await readSite(env.location.href), env.location.href);
  const reload = () => env.location.reload();
  const play = env.location.pathname; // the engine pages' own address: the skirmish's is Play
  const anyway = anywayAddress(env.location.href);
  if (problem.kind === "offline") env.addEventListener("online", reload, { once: true });
  return showProblem(env.document.body, problemFor(problem, { home, reload, play, anyway }), {
    over: true,
  });
}
