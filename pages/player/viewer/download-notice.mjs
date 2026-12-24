// What the engine page tells a phone before it starts: the replay downloads a lot, so the person
// is asked, with the approximate size, to go on or to watch a recorded replay instead. Once
// accepted the question is not asked again on this device.

import { browserStorage } from "../../shared/storage.mjs";
import { ACTIONS } from "../../ui/problems.mjs";
import { megabytes } from "../replay/megabytes.mjs";

const MIB = 1024 * 1024;

// A replay's own files on a first visit when the page cannot tell the game and map (measured:
// 177 MiB for a 1v1, 269 MiB for a 71 minute 8v8).
export const GAME_TYPICAL_BYTES = 270 * MIB;

export const GAME_STORED_FILES = 1000;

export const SKIP_BELOW_BYTES = 20 * MIB;

export const ACCEPTED_KEY = "bar-web.engine-download-accepted";

// Megabytes told roughly: rounded to 10 under 100, else to 50, and never less than the step.
function roughMb(bytes) {
  const mb = bytes / MIB;
  const step = mb < 100 ? 10 : 50;
  return Math.max(step, Math.round(mb / step) * step);
}

// "about 300 MB"
export const approximate = (bytes) => `${roughMb(bytes)} MB`;

// What a start that did not fit still needs; 0 bytes: not known.
export const neededSize = (bytes) =>
  bytes > 0 ? `about ${approximate(bytes)} more` : "more space";

export const FIRST_VISIT = {
  engine: 60 * MIB,
  content: GAME_TYPICAL_BYTES,
  contentKnown: false,
  stored: false,
};

// The bytes still to download: the engine's files not stored (and its program when any are
// missing) and the game's files and map (`contentKnown`: the page knows which, else a typical amount).
export const bytesToDownload = ({ engine, content }) => engine + content;

const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// {total, engine, content} in whole megabytes as told, so that the parts add up: a known size as
// the loading screen tells it, a typical one roughly.
function toldSizes({ engine, content, contentKnown }) {
  if (contentKnown) {
    const [total, first] = [engine + content, engine].map((n) => Number(megabytes(n)));
    return {
      total: Math.round(total),
      engine: Math.round(first),
      content: Math.round(total) - Math.round(first),
    };
  }
  const [first, rest] = [engine, content].map((n) => (n > 0 ? roughMb(n) : 0));
  return { total: first + rest, engine: first, content: rest };
}

export function noticeText(plan, what = "replay") {
  const { engine, content, contentKnown, stored } = plan;
  const told = toldSizes(plan);
  const parts = [
    engine > 0 && `about ${told.engine} MB for the engine`,
    content > 0 &&
      `${contentKnown ? "about" : "typically about"} ${told.content} MB for its game files and map`,
  ].filter(Boolean);
  const kept = stored ? " Part of it is stored on this device already." : "";
  return {
    title: `This ${what} downloads about ${told.total} MB`,
    text: `${capitalised(parts.join(" and "))}.${kept} Around 4 GB of memory is needed. Consider closing other tabs and using Wi-Fi.`,
  };
}

export const accepted = (storage = browserStorage()) => storage?.getItem(ACCEPTED_KEY) === "1";

export function remember(storage = browserStorage()) {
  try {
    storage?.setItem(ACCEPTED_KEY, "1");
  } catch {
    // asked again next time
  }
}

export function noticeCard(plan, { proceed, home, what }) {
  return {
    ...noticeText(plan, what),
    actions: [
      { label: what === "game" ? "Download and play" : "Download and watch", run: proceed },
      ...(home ? [{ label: ACTIONS.recorded, href: home }] : []),
    ],
  };
}
