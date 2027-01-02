// What a page that starts a game of one's own does before it: where the engine and the game's files
// are, whether this device can run them, and the setup from the player's choices. The skirmish page
// and the skirmish in another website's frame (embed-skirmish/) share it.

import { allowedAddress, allowedOrigins, ownOrigin } from "../../shared/own-address.mjs";
import { pagesOf } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { askedEngine, engineBuild } from "../../shared/site-engines.mjs";
import { browserStorage } from "../../shared/storage.mjs";
import { archParam, engineArch, engineDevice, WASM32 } from "../../ui/engine-support.mjs";
import { createEarlyAhead } from "../early/early-ahead.mjs";
import { readEarlyMap } from "../early/early-map.mjs";
import { requestAddresses } from "../replay/entry.mjs";
import { remembered } from "../replay/remembered.mjs";
import { sourceFromParams } from "../replay/source-param.mjs";
import { onLobby } from "../spectate/handover.mjs";
import { keptName } from "../spectate/player-name.mjs";
import { homeAddress } from "../ui/home-link.mjs";
import { PageProblem } from "../ui/page-problem.mjs";
import { asksFirst } from "../viewer/download-ask.mjs";
import { deviceProblem, engineThere, keepsFiles } from "../viewer/engine-problems.mjs";
import { barbListed, barbManifestOf, gameEngine } from "./barb-engine.mjs";
import { addressChoicesFrom, NO_SCENARIO, SCENARIOS, setupOf } from "./choices.mjs";
import { loadScenarios } from "./scenario-files.mjs";
import { FIXED_SETUP, WASM32_MAX_UNITS } from "./setup.mjs";
import { runnableChoices } from "./setup-card.mjs";
import { createStartAhead, mayFetchAhead } from "./start-ahead.mjs";
import { startRequest } from "./worker-request.mjs";

async function pageAddresses(params, here) {
  const site = await readSite(here);
  const own = (what) => ({ origins: ownOrigin(here), shape: "json", what });
  const asked = params.get("engine");
  const engine = engineBuild(askedEngine(site, asked), { lobbyPlayer: onLobby(params) });
  if (site.engine && !engine) throw new PageProblem("engineVersion", { detail: asked });
  const manifest = allowedAddress(
    params.get("manifest") ?? engine?.manifest ?? "/manifest.json",
    here,
    own("manifest="),
  );
  const barb = barbManifestOf(params.get("barbmanifest"), site, engine);
  const barbManifest = barb && allowedAddress(barb, here, own("barbmanifest="));
  const listed = barbListed(params.get("barbmanifest"), site);
  const origins = allowedOrigins(here, site);
  const pages = pagesOf(new URLSearchParams(), here, site);
  const content = pages.content.replace(/\/$/, "");
  // dev's own host first, then production's
  const thumbs = pages.lists.map((list) => new URL("thumbs/", list).href);
  const linked = sourceFromParams(params, content, pages.contentFallbacks);
  const { source } = requestAddresses(params, linked, { here, origins });
  return {
    manifest,
    barbManifest,
    listed,
    origins,
    source,
    thumbs,
    home: homeAddress(site, here),
    version: engine?.version ?? null,
    light: engine?.light === true,
    release: site.release,
  };
}

function checkDevice(arch, params) {
  const device = engineDevice(globalThis, { withIsolation: true });
  const cannot = deviceProblem(device, "skirmishMissing", arch, params);
  if (cannot) throw cannot;
}

export const archSetup = (setup, arch) =>
  arch === WASM32 ? { ...setup, maxUnits: WASM32_MAX_UNITS } : setup;

// null where nothing is to be fetched while the card is open. first: start-ahead.mjs
function startAhead(request, first) {
  const { connection } = navigator;
  const may =
    request.source.kind === "http" && mayFetchAhead({ connection, asksFirst: asksFirst() });
  return may ? createStartAhead(request, { first }) : null;
}

/**
 * The page's addresses, the engine's build (`arch`), whether there is one with BARb, and what may be
 * fetched while the player still chooses (`earlyAhead`, `ahead`). Throws where the device cannot.
 */
export async function preparedStart(params, options, here = location.href) {
  const addresses = await pageAddresses(params, here);
  const { manifest, barbManifest, listed, origins, source } = addresses;
  const arch = engineArch(archParam(params), engineDevice(), true);
  checkDevice(arch, params);
  const filesKept = await keepsFiles(engineDevice());
  const barb = barbManifest ? listed || (await engineThere(barbManifest)) : false;
  const cardEngine = gameEngine({ barb, barbManifest, manifest, withBarb: false });
  const earlyAhead = createEarlyAhead((setup) => readEarlyMap(source, setup));
  const bringEarly = async (setup) => options.early && earlyAhead.bring(setup);
  const ahead = startAhead(
    { manifest: cardEngine, arch, source, origins, ...startRequest(options) },
    bringEarly,
  );
  return { ...addresses, arch, filesKept, barb, earlyAhead, ahead };
}

// The same choices give the same setup: what was fetched ahead has the sides that were drawn.
function setupDrawer({ arch, barb }, loading, address) {
  const drawnFor = remembered(
    async (picked) => {
      // a data host that does not answer holds up a scenario alone
      const scenarios = picked.scenario === NO_SCENARIO ? {} : await loading;
      const known = { scenarios, address };
      return archSetup(setupOf(runnableChoices(picked, barb), Math.random, known), arch);
    },
    { keyOf: JSON.stringify },
  );
  // The name may change on the card.
  return async (picked) => {
    const setup = await drawnFor(picked);
    return { ...setup, playerName: keptName(browserStorage()) ?? setup.playerName };
  };
}

/**
 * The setup of a game of one's own: of `choices`, or with `ask` of what it resolves to. `ask` gets
 * what the setup card needs (setup-card.mjs askSetup) and tells `onChoice` of each choice on it.
 */
export async function chosenSetup(start, params, { choices, ask = null }) {
  const { source, barb, thumbs, ahead } = start;
  const loading = loadScenarios(source, FIXED_SETUP.game, SCENARIOS);
  const setupFor = setupDrawer(start, loading, addressChoicesFrom(params));
  const onChoice = (picked, pictured) => ahead?.choose(setupFor(picked), pictured);
  const asked = ask ? await ask(choices, { scenarios: loading, barb, thumbs, onChoice }) : choices;
  const runnable = runnableChoices(asked, barb);
  if (runnable !== asked)
    console.warn(`[skirmish] this site has no engine with BARb: ${runnable.ai}, not ${asked.ai}`);
  return { setup: await setupFor(asked), choices: runnable };
}
