// The watch page of a replay that is being converted on demand: it waits, and the replay starts
// by itself (docs/site.md, "Converting a replay on demand").

import { conversionsPath, readConversion } from "../../shared/conversions.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { isLate } from "../../ui/conversion-texts.mjs";
import { track } from "../../usage/track.mjs";
import { PageProblem } from "../ui/page-problem.mjs";
import { mountWaiting } from "./conversion-view.mjs";
import { pageReplayId, readLinkAddresses, readReadyAddresses } from "./link-addresses.mjs";

const ASK_MS = 20_000;
const ASK_SELDOM_MS = 60_000; // nobody looks, or it is late anyway

export const askAgainAfter = (waiting, { hidden, now }) =>
  hidden || isLate(waiting, now) ? ASK_SELDOM_MS : ASK_MS;

/**
 * Asks until the replay is no longer waited for: "ready", "failed", or "none" once the request is
 * too old.
 * An answer that did not come changes nothing.
 */
export async function untilConverted(first, { ask, show, pause }) {
  let current = first;
  while (current.state === "waiting") {
    show(current);
    await pause(current);
    current = (await ask()) ?? current;
  }
  return current;
}

// Resolves after `ms`, or as soon as the page is shown again.
function pauseOrShown(ms, doc = document) {
  return new Promise((resolve) => {
    const end = () => {
      clearTimeout(timer);
      doc.removeEventListener("visibilitychange", onShown);
      resolve();
    };
    const onShown = () => doc.visibilityState === "visible" && end();
    const timer = setTimeout(end, ms);
    doc.addEventListener("visibilitychange", onShown);
  });
}

const hidden = () => document.visibilityState === "hidden";

async function untilShown() {
  while (hidden()) await pauseOrShown(ASK_SELDOM_MS);
}

const secondsWaited = (waiting) =>
  Math.round((waiting.waitedMs + Date.now() - waiting.answeredAt) / 1000);

async function waitFor(first, ask, view) {
  let last = first;
  const show = (waiting) => {
    last = waiting;
    view.show(waiting);
  };
  const pause = (waiting) =>
    pauseOrShown(askAgainAfter(waiting, { hidden: hidden(), now: Date.now() }));
  const end = await untilConverted(first, { ask, show, pause });
  if (end.state !== "ready") return end;
  track("converted_open", {
    waited_s: secondsWaited(last),
    estimate_s: Math.round(last.expectedMs / 1000),
  });
  view.ready();
  await untilShown(); // a tab in the background starts nothing
  return end;
}

// The addresses of a replay the page did not find, once it is converted; throws `missing`, or
// with why it cannot be converted or the way to ask for it, when it is not on its way.
async function convertedAddresses(missing, canvas) {
  const here = location.href;
  const site = await readSite(here);
  const [path, id] = [conversionsPath(site), pageReplayId(here)];
  if (!path || !id) throw missing;
  const ask = () => readConversion(path, id);
  let now = await ask();
  if (now === null) throw missing;
  const waited = now.state === "waiting";
  if (waited) {
    const view = mountWaiting(canvas, now, site);
    now = await waitFor(now, ask, view).finally(view.remove);
  }
  if (now.state === "ready") return readReadyAddresses(here);
  if (now.state === "failed") throw new PageProblem("unconvertible", { detail: now.reason });
  throw new PageProblem(waited ? "notConverted" : "unconverted", { detail: id });
}

/**
 * The page's addresses and its loading screen (openLoading makes one). While a replay is being
 * converted the waiting page stands in the loading screen's place; `waited`: it did.
 */
export async function openedAddresses(canvas, openLoading) {
  const loading = openLoading();
  try {
    return { addresses: await readLinkAddresses(location.href), loading, waited: false };
  } catch (error) {
    if (!(error instanceof PageProblem) || error.kind !== "missing") throw error;
    loading.done();
    const addresses = await convertedAddresses(error, canvas);
    return { addresses, loading: openLoading(), waited: true };
  }
}
