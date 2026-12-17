// Tells when a live game's engine stops publishing pictures for STALL_MS. A pause counts as alive.
// A blocked engine usually waits for a game file the page has not fetched yet (replay/fallback.mjs).

import { element } from "../../ui/dom.mjs";

export const STALL_MS = 8000;

const seconds = (ms) => Math.round(ms / 1000);

// `now()` in ms.
export function createEngineWatch(now = () => performance.now()) {
  let count;
  let changedAt = now();
  let waiting = null; // {file, since}
  return {
    // `published` is undefined before the first picture.
    seen(published, paused = false) {
      if (paused) changedAt = now();
      if (published === undefined || published === count) return;
      count = published;
      changedAt = now();
    },
    waitingFor(file) {
      waiting = file ? { file, since: now() } : null;
    },
    stopped() {
      const quiet = now() - changedAt;
      if (count === undefined || quiet < STALL_MS) return undefined;
      const stalled = `engine stopped: no new picture for ${seconds(quiet)} s`;
      if (!waiting) return stalled;
      return `${stalled}, waiting ${seconds(now() - waiting.since)} s for the game file ${waiting.file}`;
    },
  };
}

// A battle that ended stops its engine too, so the end wins over the stall.
export function statusLine({ notice, ended, stopped, playback }) {
  return [notice, ended ?? stopped ?? playback].filter(Boolean).join("\n");
}

export function logButton(body, lines, save = saveText) {
  const existing = body.querySelector?.("#engine-log");
  if (existing) return existing;
  const button = element("button", {
    id: "engine-log",
    type: "button",
    textContent: "Download engine log",
    onclick: () => save(lines.join("\n"), "engine-log.txt"),
  });
  body.append(button);
  return button;
}

function saveText(text, name) {
  const link = element("a", {
    href: URL.createObjectURL(new Blob([text], { type: "text/plain" })),
    download: name,
  });
  link.click();
  URL.revokeObjectURL(link.href);
}
