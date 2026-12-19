// What the pages say when something goes wrong, in one table so every unhappy state reads the
// same way (docs/interface-guide.md, "When something goes wrong").

export const ACTIONS = {
  retry: "Try again",
  home: "All replays",
  recorded: "Watch recorded replays",
  reload: "Reload",
  play: "Back to Play",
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
  replayFailed: (error) => ({
    title: "The replay did not load",
    text: `${reasonOf(error)}. Check your connection, then try again.`,
  }),
  noDrawing: () => ({
    title: "This browser cannot draw the replay",
    text: "The replay is drawn by the graphics card, through WebGPU or WebGL2, and this browser offers neither here. Use a recent Chrome, Edge, Firefox or Safari, with hardware acceleration on.",
  }),
  damaged: () => ({
    title: "The replay could not be read",
    text: "Try again. If it fails again, this recording is damaged.",
  }),
  gpuLost: () => ({
    title: "The graphics stopped working",
    text: "The browser's graphics device dropped. Please reload the page.",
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
  outOfMemory: () => ({
    title: "The game ran out of memory",
    text: "This device could not hold the game. Try a smaller map or fewer AIs.",
  }),
  updated: () => ({
    title: "This site was updated",
    text: "A part of the page from the version you opened is gone. Reload to go on from where you are.",
  }),
  linkRefused: () => ({
    title: "This link is not one of this site's",
    text: "It names an address outside this site, so nothing was loaded from it. The replays are on the list.",
  }),
  storageRefused: () => ({
    title: "Nothing is kept on this device",
    text: "This browser does not let the page keep your place or settings; they last while the page is open.",
  }),
};
