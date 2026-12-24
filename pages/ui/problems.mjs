// What the pages say when something goes wrong, in one table so every unhappy state reads the
// same way (docs/interface-guide.md, "When something goes wrong").

import { failureText, refusalText } from "./conversion-texts.mjs";

export const ACTIONS = {
  retry: "Try again",
  home: "All replays",
  convert: "Submit it",
  recorded: "Watch recorded replays",
  reload: "Reload",
  play: "Back to Play",
  room: "Back to the room",
  leaveGame: "Leave game",
  anyway: "Try anyway",
};

// Keeps its status, so a missing file (404) can be told from a server that is down (5xx) or a
// connection that failed (no status).
export class HttpError extends Error {
  constructor(url, status) {
    super(`${url}: HTTP ${status}`);
    this.status = status;
  }
}

export const isMissing = (error) => error?.status === 404;

// Worth asking again: anything but a missing file or a file that is not what it should be.
export const isRetryable = (error) => !isMissing(error) && !error?.wrongFormat;

export function reasonOf(error) {
  if (typeof error?.status === "number")
    return `The server answered with an error (HTTP ${error.status})`;
  return "The server could not be reached";
}

export const PROBLEMS = {
  offline: (what) => ({
    title: "You are offline",
    text: `${what} loads by itself when the connection is back.`,
  }),
  listFailed: (error) => ({
    title: "The replay list did not load",
    text: `${reasonOf(error)}. Check your connection, then try again.`,
  }),
  listMissing: () => ({
    title: "No replay list here",
    text: "This site has no replay list at the moment. Try again later.",
  }),
  replayMissing: () => ({
    title: "This replay is not here",
    text: "It may have been withdrawn, or the link is incomplete. Pick another one from the list.",
  }),
  replayWithdrawn: () => ({
    title: "This replay is no longer available",
    text: "Pick another one from the list.",
  }),
  replayUnconverted: () => ({
    title: "This replay is not here",
    text: "Submit it to watch it here, if bar-rts.com still has it.",
  }),
  replayUnconvertible: (reason) => ({
    title: "This replay is not here",
    text: failureText(reason),
  }),
  conversionRefused: (answer) => ({
    title: "This replay is not here",
    text: refusalText(answer),
  }),
  replayNotConverted: () => ({
    title: "This replay could not be prepared",
    text: "Something went wrong with it. You can submit it again.",
  }),
  replayFailed: (error) => ({
    title: "The replay did not load",
    text: `${reasonOf(error)}. Check your connection, then try again.`,
  }),
  noDrawing: () => ({
    title: "This browser cannot draw the replay",
    text: "The replay is drawn by the graphics card, through WebGPU or WebGL2, and this browser offers neither here. Use a recent Chrome, Edge, Firefox or Safari, with hardware acceleration on.",
  }),
  cannotDraw: () => ({
    title: "This browser cannot draw the game",
    text: "It offers no WebGPU or WebGL2 for it here. Turn on hardware acceleration, set the renderer to automatic in the settings, or use a recent Chrome, Edge, Firefox or Safari.",
  }),
  browserLacks: () => ({
    title: "This browser cannot play the replay",
    text: "Update this browser to a current version. On an iPhone or iPad, update iOS or turn off Lockdown Mode for this site.",
  }),
  damaged: () => ({
    title: "The replay could not be read",
    text: "Try again. If it fails again, this recording is damaged.",
  }),
  gpuLost: () => ({
    title: "The graphics stopped working",
    text: "The browser's graphics device dropped. Please reload the page.",
  }),
  graphicsLost: () => ({
    title: "The graphics stopped working",
    text: "The browser took them away. Reload to go on from the same moment.",
  }),
  graphicsReturning: () => ({
    title: "The graphics stopped working",
    text: "The replay loads again and goes on from the same moment.",
  }),
  hostGpuLost: () => ({
    title: "The graphics stopped working",
    text: "The browser's graphics device dropped, and the game has ended.",
  }),
  engineMissing: (missing) => ({
    title: missing,
    text: "Recorded replays play on any device.",
  }),
  skirmishMissing: (missing) => ({
    title: missing.replace(/^Engine replays need/, "A skirmish needs"),
    text: "Recorded replays play on any device.",
  }),
  engineOff: () => ({
    title: "Engine replays are not offered here",
    text: "This site plays recorded replays.",
  }),
  engineVersion: (version) => ({
    title: `Engine ${version} is not on this site yet`,
    text: "A game plays only on the engine it was made with. Recorded replays play on any engine.",
  }),
  engineFailed: (step, why) => ({
    title: "The engine replay did not start",
    text: `It stopped while ${step}: ${why}. Try again, or watch a recorded replay.`,
  }),
  gameStopped: (why) => ({
    title: "The game stopped",
    text: `The engine stopped during the game.${why ? ` ${why.replace(/\.?$/, ".")}` : ""}`,
  }),
  gameLost: () => ({
    title: "The connection to the game was lost",
    text: "The game goes on without you.",
  }),
  outOfMemory: () => ({
    title: "The game ran out of memory",
    text: "This device could not hold the game. Try a smaller map or fewer AIs.",
  }),
  updated: () => ({
    title: "This site was updated",
    text: "A part of the page from the version you opened is gone. Reload to go on from where you are.",
  }),
  otherRelease: () => ({
    title: "This site was updated",
    text: "Reload to play on the new version.",
  }),
  linkRefused: () => ({
    title: "This link is not one of this site's",
    text: "It names an address outside this site, so nothing was loaded from it. The replays are on the list.",
  }),
  filesRefused: () => ({
    title: "This browser blocks the game's files",
    text: "The game keeps its files in the browser's storage, which is off here. Use a normal window, not a private one, or allow site data.",
  }),
  storageShort: (size) => ({
    title: "Not enough space for the game",
    text: `The game needs ${size} in this browser's storage. Free some space on this device, then try again.`,
  }),
  partMissing: () => ({
    title: "A part of the game is missing",
    text: "The server does not have one of its files. Try again in a few minutes.",
  }),
  serverFailed: () => ({
    title: "The server did not send the game",
    text: "It answered with an error several times. Try again in a few minutes.",
  }),
  partDamaged: () => ({
    title: "A part of the game arrived damaged",
    text: "It was downloaded several times and was wrong each time. Try again, or use another connection.",
  }),
  partRefused: () => ({
    title: "A part of the game did not arrive",
    text: "The rest came through, so something in this browser or network may block it. Try again, or use another connection.",
  }),
  notStarted: () => ({
    title: "The game did not start",
    text: "Something went wrong while it was loading. Try again. The log below says more.",
  }),
  storageRefused: () => ({
    title: "Nothing is kept on this device",
    text: "This browser does not let the page keep your place or settings; they last while the page is open.",
  }),
};
