// The game page's side of game-frame.mjs: with net=parent, the viewer or skirmish page takes the
// game from its parent instead of from a gateway, and tells the parent when the engine connects.

import { isNewer } from "../../ui/release-watch.mjs";
import { PageProblem } from "../ui/page-problem.mjs";

// (engine: CPreGame "using client IP <ip> and port <port>")
const CONNECTING = /using client IP \S+ and port \d+/;

// Throws on net=parent outside the lobby page's frame.
export function handedOver(params, win = globalThis) {
  if (params.get("net") !== "parent") return null;
  let online;
  try {
    online = win.parent !== win ? win.parent.barOnline : undefined;
  } catch {
    online = undefined; // another origin's page
  }
  if (!online?.game) throw new Error("net=parent: this page runs only in BAR online's frame");
  return online;
}

// Throws when the framing page is of another release than this one (`own`): it was opened before a
// deploy, and its engines and hand-over may not be this page's.
export function requireSameRelease(own, win = globalThis) {
  let framing;
  try {
    framing = win.parent !== win ? win.parent.barOnline?.release : undefined;
  } catch {
    return; // another origin's page: handedOver refuses it
  }
  if (isNewer(framing, own))
    throw new PageProblem("otherRelease", { cause: `${framing} frames ${own}` });
}

// The framing room's lobby, for its people and chat on the loading screen.
export function framedLobby(win = globalThis) {
  try {
    const lobby = win.parent !== win ? win.parent.barOnline?.lobby : null;
    return typeof lobby?.room === "function" && typeof lobby.say === "function" ? lobby : null;
  } catch {
    return null; // another origin's page
  }
}

export const handedGame = (params, win = globalThis) => handedOver(params, win)?.game ?? null;

export const workerHandover = ({ script, battle, shownName }) => ({
  script,
  battle,
  ...(shownName ? { shownName } : {}),
});

// The data sources add "/<path>" themselves.
export const contentBase = (game) => game.content.replace(/\/+$/, "");

export function withContentOrigin(origins, game) {
  return game ? [...new Set([...origins, new URL(game.content).origin])] : origins;
}

export function reportConnect(online, next) {
  let told = false;
  return (lines) => {
    if (!told && online && lines.some((line) => CONNECTING.test(line))) {
      told = true;
      online.engineConnected();
    }
    return next(lines);
  };
}
