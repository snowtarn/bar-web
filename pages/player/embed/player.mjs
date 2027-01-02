// The embedded player: the watch page's player with a recording that the page around it has, and
// that page's wishes (docs/embedding.md).

import { serveFetches } from "../../../renderer/ts/stream/dist/index.js";
import { contentFallbacks } from "../../shared/data-sources.mjs";
import { finerModelsAt } from "../../shared/finer-models.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { mountCreditLink } from "../../ui/credit-link.mjs";
import { WorldMarkers } from "../ui/world-markers.mjs";
import { pageMeasures } from "../watch/measures.mjs";
import { watchReplayEnd } from "../watch/replay-end.mjs";
import { showFailure, watch } from "../watch/watch.mjs";
import { commandsOn, Refused } from "./commands.mjs";
import { GUEST_MINIMAP, GUEST_RECORDING, GUEST_STORE, guestFetch } from "./guest-files.mjs";
import { OuterPage } from "./outer-page.mjs";
import { switchOff } from "./parts.mjs";
import { TO_PLAYER } from "./protocol.mjs";
import { StateTeller } from "./state.mjs";

const FIRST_BYTE_MS = 60_000; // the page around may fetch the file first, and it comes whole

const ALONE = "This page is the player that other websites show in a page of theirs.";

/** Commands that come before the interface is there wait for it, in their order. */
function commandQueue(say) {
  let arrived;
  const commands = new Promise((resolve) => {
    arrived = resolve;
  });
  const obey = async (message) => {
    try {
      await (await commands)[message.type]?.(message);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      say("error", { kind: "message", text: error.message.slice(0, 200) });
    }
  };
  const on = Object.fromEntries(Object.keys(TO_PLAYER).map((name) => [name, obey]));
  return { on, arrived };
}

function guestSource(outer, open, site, arrived) {
  const content = new URL("content/", site.data).href;
  const fallbacks = contentFallbacks(site);
  const fetchFn = guestFetch({
    ask: (name) => outer.files.ask(name),
    stores: [content, ...fallbacks, finerModelsAt(site)],
  });
  const files = () => {
    const { port1, port2 } = new MessageChannel();
    serveFetches(port1, fetchFn);
    return port2;
  };
  const addresses = {
    rec: GUEST_RECORDING,
    content,
    fallbacks: [...fallbacks, GUEST_STORE],
    minimap: GUEST_MINIMAP,
    details: {},
  };
  return {
    fetch: fetchFn,
    open: async (_canvas, openLoading) => ({ addresses, loading: openLoading(), waited: false }),
    opening: () => ({ files: files(), firstByteTimeoutMs: FIRST_BYTE_MS }),
    start: () => ({ seconds: open.seconds }),
    settings: { embedded: true, helpMode: null },
    keeps: false,
    failed: (problem) => tellFailure(outer, problem),
    mounted: ({ ui }) => mounted({ ctx: ui.ctx, outer, open, arrived }),
  };
}

async function mounted({ ctx, outer, open, arrived }) {
  const teller = new StateTeller(ctx, (type, fields) => outer.say(type, fields));
  ctx.marks.onPress = ({ id }) => outer.say("timelineClick", { id });
  ctx.markers = new WorldMarkers(ctx.viewer, ctx.canvas, (id) => outer.say("markerClick", { id }));
  ctx.onExtra = (id) => outer.say("buttonClick", { id });
  await ctx.ready;
  const commands = commandsOn(ctx, teller);
  commands.off({ parts: open.off ?? [] });
  if (open.paused) commands.pause();
  const { first, last, perSecond } = ctx.transport;
  outer.say("opened", { seconds: (last - first) / perSecond });
  commands.state({ topics: open.state ?? [] });
  arrived(commands);
  teller.start();
  watchReplayEnd(document.body, ctx.transport, {});
}

const tellFailure = (outer, error) =>
  outer.say("error", {
    kind: error.kind ?? "failed",
    text: `${error.message ?? error}`.split("\n")[0].slice(0, 200),
  });

/** Runs the page: meets the page around it and plays what that has. */
export async function startEmbedded(page, params) {
  mountCreditLink(document.body);
  if (window.parent === window) {
    page.status.textContent = ALONE;
    return null;
  }
  const { on, arrived } = commandQueue((type, fields) => outer.say(type, fields));
  const outer = new OuterPage(on);
  const open = await outer.meet();
  switchOff(open.off ?? []);
  const source = guestSource(outer, open, await readSite(location.href), arrived);
  try {
    return await watch(page, params, pageMeasures, source);
  } catch (error) {
    console.error(error);
    showFailure(error, page.status, page);
    tellFailure(outer, error);
    return { error: `${error?.stack ?? error}` };
  }
}
