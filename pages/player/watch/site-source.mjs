// The watch page's own recording: one the site has, found by the page's address, and what the site
// puts around it: the replay's events, the next replay, the ways to its other pages. Another page
// that plays a recording gives watch() a source of its own (embed/guest-source.mjs).
//   fetch(url, init)            for everything that belongs to the recording
//   open(canvas, openLoading)   {addresses: {rec, minimap, content, fallbacks, details}, loading, waited}
//   opening()                   more of the player's OpenOptions, asked for each time it opens (optional)
//   start(recovery)             more of where to start: {seconds} (optional)
//   settings                    more of the interface's options (optional)
//   keeps                       false: nobody is told that the browser keeps no settings (optional)
//   mounted(parts)              the interface is there
//   problem(error)              what to show for a recording that did not open (optional)
//   failed(problem)             playback has ended for good (optional)

import { markOpened } from "../../shared/watch-order.mjs";
import { askableProblem, openedAddresses } from "./conversion-wait.mjs";
import { pageReplayId } from "./link-addresses.mjs";
import { fetchAhead, nextReplay } from "./next-replay.mjs";
import { endAddresses, watchReplayEnd, winnerOf } from "./replay-end.mjs";
import { showReplayEvents } from "./replay-events.mjs";

// The replay the end card offers. Its first files are fetched while this one plays out.
async function findNext(current) {
  const next = await nextReplay(current, location.href);
  if (next) fetchAhead(next.href);
  return next;
}

async function mounted({ ui, viewer, addresses, site, gate }) {
  const current = { id: pageReplayId(location.href), players: addresses.details.players };
  if (current.id) markOpened(current.id);
  showReplayEvents(ui.ctx, {
    path: site.replayEvents,
    id: current.id,
    fetchFn: gate.at("side"),
  });
  watchReplayEnd(document.body, ui.ctx.transport, {
    ...(await endAddresses(location.href)),
    mapFile: viewer.map.fileName,
    winner: winnerOf(addresses.details),
    findNext: () => findNext(current),
  });
}

export const siteSource = {
  fetch: (url, init) => fetch(url, init),
  open: openedAddresses,
  problem: askableProblem,
  mounted,
};
