// What the engine page tells a phone before it starts: the replay downloads a lot, so the person
// is asked, with the approximate size, to go on or to watch a recorded replay instead. Once
// accepted the question is not asked again on this device.

import { browserStorage } from "../../shared/storage.mjs";
import { ACTIONS } from "../../ui/problems.mjs";

const MIB = 1024 * 1024;

// A replay's own files on a first visit when the page cannot tell the game and map (measured:
// 177 MiB for a 1v1, 269 MiB for a 71 minute 8v8).
export const GAME_TYPICAL_BYTES = 270 * MIB;

export const GAME_STORED_FILES = 1000;

export const SKIP_BELOW_BYTES = 20 * MIB;

export const ACCEPTED_KEY = "bar-web.engine-download-accepted";

// The program's address: the manifest's `wasm` (a built site's is on a data host), else beside the
// script.
const programAddress = (manifest, base) =>
  new URL(manifest.wasm ?? String(manifest.engine).replace(/\.js$/, ".wasm"), base);

export async function programBytesOf(manifest, base, fetchFn = fetch) {
  const url = programAddress(manifest, base);
  try {
    const answer = await fetchFn(url, { method: "HEAD" });
    return Number(answer.headers.get("content-length")) || 0;
  } catch {
    return 0;
  }
}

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

export function noticeText(plan, what = "replay") {
  const { engine, content, contentKnown, stored } = plan;
  const parts = [
    engine > 0 && `about ${approximate(engine)} for the engine`,
    content > 0 &&
      `${contentKnown ? "about" : "typically about"} ${approximate(content)} for its game files and map`,
  ].filter(Boolean);
  const kept = stored ? " Part of it is stored on this device already." : "";
  // the total is the parts as told, so the two add up
  const total = [engine, content].filter((bytes) => bytes > 0).map(roughMb);
  return {
    title: `This ${what} downloads about ${total.reduce((a, b) => a + b, 0)} MB`,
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
