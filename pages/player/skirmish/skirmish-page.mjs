// The skirmish page: a game against AIs from the player's choices.
//   engine=VERSION     the site's engine of that version
//   manifest=PATH      the engine's files on the page's own origin
//   wasm=32|64         the engine build, default wasm64 where the browser has 64-bit memory
//   barbmanifest=PATH  the engine with BARb
//   source=S           where the game and map come from
//   difficulty=D       the opponent, as the setup card names it
//   play=1&net=parent  a game on BAR's server in the online page's frame (net-game.mjs)
// More options in options.mjs and choices.mjs.

import { allowedAddress, allowedOrigins, ownOrigin } from "../../shared/own-address.mjs";
import { pageAddress, pagesOf } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { askedEngine, engineBuild } from "../../shared/site-engines.mjs";
import { browserStorage } from "../../shared/storage.mjs";
import { archParam, engineArch, engineDevice, WASM32 } from "../../ui/engine-support.mjs";
import { pageFeedback } from "../../ui/page-feedback.mjs";
import { startReleaseNotice } from "../../ui/release-notice.mjs";
import { mountSiteFoot } from "../../ui/site-foot.mjs";
import { mountSiteNav } from "../../ui/site-nav.mjs";
import { mountThreadSetting } from "../../ui/thread-setting.mjs";
import { startUsage } from "../../usage/index.mjs";
import { createEarlyAhead } from "../early/early-ahead.mjs";
import { readEarlyMap } from "../early/early-map.mjs";
import { factsOfRoom, factsOfSetup } from "../history/game-log.mjs";
import { gameStore } from "../history/game-store.mjs";
import { requestAddresses } from "../replay/entry.mjs";
import { keepStorage } from "../replay/keep-storage.mjs";
import { remembered } from "../replay/remembered.mjs";
import { sourceFromParams } from "../replay/source-param.mjs";
import { onLobby, requireSameRelease } from "../spectate/handover.mjs";
import { keptName } from "../spectate/player-name.mjs";
import { roomSetupAddress } from "../spectate/room-setup.mjs";
import { playerNameOf } from "../spectate/sync-warning.mjs";
import { homeAddress } from "../ui/home-link.mjs";
import { PageProblem, refusalProblem, showPageProblem } from "../ui/page-problem.mjs";
import { navigationType } from "../ui/resume.mjs";
import { askDownload, asksFirst } from "../viewer/download-ask.mjs";
import {
  deviceProblem,
  engineThere,
  keepsFiles,
  requireEngine,
} from "../viewer/engine-problems.mjs";
import { barbListed, barbManifestOf, gameEngine } from "./barb-engine.mjs";
import {
  addressChoicesFrom,
  choicesFrom,
  NO_SCENARIO,
  rememberChoices,
  SCENARIOS,
  setupOf,
  startsAtOnce,
} from "./choices.mjs";
import { gameFailure, wasm32Address, wasm32Reason } from "./game-failure.mjs";
import { againAddress, GAME_PARAM, gameAddress, newGameId } from "./game-record.mjs";
import { headingOfSetup } from "./load-heading.mjs";
import { endRoomGame, inRoom, netGameFrom, roomHostFrom, wayOut } from "./net-game.mjs";
import { runsCheck, skirmishOptions } from "./options.mjs";
import {
  answerRunning,
  pastGameText,
  reloadedInLoad,
  runsElsewhere,
  showPastGame,
} from "./past-game.mjs";
import { loadScenarios } from "./scenario-files.mjs";
import { FIXED_SETUP, needsBarb, WASM32_MAX_UNITS } from "./setup.mjs";
import { askSetup, runnableChoices } from "./setup-card.mjs";
import { startSkirmish } from "./skirmish.mjs";
import { createStartAhead, mayFetchAhead } from "./start-ahead.mjs";
import { kindOf, trackKind, trackWasm32Retry } from "./usage-events.mjs";
import { startRequest } from "./worker-request.mjs";

const params = new URLSearchParams(location.search);
const status = document.getElementById("status");
const page = { canvas: document.querySelector("canvas"), status };
const usage = startUsage("engine"); // a no-op unless the site has usage statistics

async function pageAddresses(here = location.href) {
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

const pageArch = () => engineArch(archParam(params), engineDevice(), true);

function checkDevice(arch) {
  const device = engineDevice(globalThis, { withIsolation: true });
  const cannot = deviceProblem(device, "skirmishMissing", arch, params);
  if (cannot) throw cannot;
}

const archSetup = (setup, arch) =>
  arch === WASM32 ? { ...setup, maxUnits: WASM32_MAX_UNITS } : setup;

async function checkEngine({ manifest, light, release, ...request }) {
  await requireEngine(manifest, { own: release });
  // a phone is told the download size first
  const content = request.source.kind === "http" && request.setup ? request : undefined;
  await askDownload(manifest, "game", { content, light });
}

// null where the site has no room page. A development server has them all.
function roomOpener(site) {
  if (site.pages && !site.pages.room) return null;
  const roomPage = pageAddress(site, "room", location.href);
  return (choices, open) => {
    rememberChoices(choices); // "Only me" in the room comes back to them
    location.assign(roomSetupAddress(roomPage, choices, open));
  };
}

// The site's header and footer show only until the setup is answered.
async function withSiteNav(ask) {
  const site = await readSite(location.href);
  const nav = mountSiteNav(document.body, { site, current: "skirmish" });
  document.documentElement.dataset.nav = "";
  const feedback = pageFeedback();
  mountThreadSetting(nav.slot, { feedback: feedback.open });
  let foot = null;
  try {
    const answer = ask(site);
    foot = mountSiteFoot(document.body, { feedback: feedback.open }); // after the card
    return await answer;
  } finally {
    nav.remove();
    foot?.remove();
    feedback.remove(); // the game's interface has its own
    delete document.documentElement.dataset.nav;
  }
}

// null where nothing is to be fetched while the card is open. first: start-ahead.mjs
function startAhead(request, first) {
  const { connection } = navigator;
  const may =
    request.source.kind === "http" && mayFetchAhead({ connection, asksFirst: asksFirst() });
  return may ? createStartAhead(request, { first }) : null;
}

// The card is skipped with start=1 or a check. `ahead` hears of each choice on it (start-ahead.mjs).
async function chosenSetup(options, { source, arch, barb, thumbs, ahead }) {
  const choices = choicesFrom(params);
  const address = addressChoicesFrom(params);
  const loading = loadScenarios(source, FIXED_SETUP.game, SCENARIOS);
  // The same choices give the same setup: what was fetched ahead has the sides that were drawn.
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
  const setupFor = async (picked) => {
    const setup = await drawnFor(picked);
    return { ...setup, playerName: keptName(browserStorage()) ?? setup.playerName };
  };
  status.textContent = "";
  const asked =
    startsAtOnce(params) || runsCheck(options)
      ? choices
      : await withSiteNav((site) =>
          askSetup(document.body, choices, {
            scenarios: loading,
            barb,
            thumbs,
            openRoom: roomOpener(site),
            onChoice: (picked, pictured) => ahead?.choose(setupFor(picked), pictured),
          }),
        );
  const runnable = runnableChoices(asked, barb);
  if (runnable !== asked)
    console.warn(`[skirmish] this site has no engine with BARb: ${runnable.ai}, not ${asked.ai}`);
  rememberChoices(runnable);
  return { setup: await setupFor(asked), choices: runnable };
}

async function showPast(id) {
  const record = await gameStore().get(id);
  const running = record ? await runsElsewhere(id) : false;
  const again = (go) => {
    rememberChoices(record.choices);
    go(againAddress(location.href, { start: true }));
  };
  if (reloadedInLoad(record, { running, navigation: navigationType() }))
    return again((address) => location.replace(address));
  status.textContent = "";
  showPastGame(document.body, pastGameText(record, { running, date: startDate }), {
    again: () => again((address) => location.assign(address)),
    fresh: () => location.assign(againAddress(location.href)),
  });
}

const startDate = (ms) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// A game against AIs gets an address of its own, by which it is found again.
function soloGame({ setup, choices }) {
  const id = newGameId();
  history.replaceState(null, "", gameAddress(location.href, id));
  return {
    facts: { id, mode: "solo", ...factsOfSetup(setup), choices, heading: headingOfSetup(setup) },
    onEnd: answerRunning(id),
    again: againAddress(location.href, { start: true }),
    fresh: againAddress(location.href),
  };
}

function hostedGame({ setup, roomId, gameOver }) {
  const facts = { id: newGameId(), mode: "room", room: roomId, ...factsOfSetup(setup) };
  return { facts, onEnd: gameOver };
}

function netGame({ byLink, room, online }) {
  const { script, battle } = online.game;
  const people = online.lobby.room();
  const place = byLink ? { mode: "room", room } : { mode: "lobby", battle: people?.battle ?? null };
  const facts = factsOfRoom(people, battle, playerNameOf(script));
  return { facts: { id: newGameId(), ...place, ...facts } };
}

// What this device keeps of the game. Checks keep nothing, nor an address of their own.
function recordFor({ chosen, hosted, net }, options) {
  if (runsCheck(options)) return null;
  if (hosted) return hostedGame(hosted);
  return net ? netGame(net) : soloGame(chosen);
}

async function playGame(options) {
  if (inRoom(params)) requireSameRelease((await readSite(location.href)).release);
  const { manifest, barbManifest, listed, origins, source, thumbs, home, version, light, release } =
    await pageAddresses();
  const arch = pageArch();
  checkDevice(arch);
  const filesKept = await keepsFiles(engineDevice());
  const net = netGameFrom(params, globalThis, source);
  const hosted = roomHostFrom(params);
  trackKind(kindOf({ net, hosted })).catch(() => {}); // no digest outside a secure context
  const barb = barbManifest ? listed || (await engineThere(barbManifest)) : false;
  const cardEngine = gameEngine({ barb, barbManifest, manifest, withBarb: false });
  const earlyAhead = createEarlyAhead((setup) => readEarlyMap(source, setup));
  const bringEarly = async (setup) => options.early && earlyAhead.bring(setup);
  const ahead = startAhead(
    { manifest: cardEngine, arch, source, origins, ...startRequest(options) },
    bringEarly,
  );
  const chosen =
    hosted || net ? null : await chosenSetup(options, { source, arch, barb, thumbs, ahead });
  if (!runsCheck(options)) keepStorage(); // nobody waits for the browser's answer
  const setup = hosted ? archSetup(hosted.setup, arch) : chosen?.setup;
  const withBarb = net ? net.ai === "BARb" : needsBarb(setup);
  const engine = gameEngine({ barb, barbManifest, manifest, withBarb });
  const hostRoom = hosted?.socket;
  const request = { source, setup, arch, hostRoom, ...startRequest(options) };
  await checkEngine({ manifest: engine, light, release, ...request });
  const record = recordFor({ chosen, hosted, net }, options);
  const game = {
    setup,
    net,
    source,
    origins,
    home,
    arch,
    thumbs,
    hostRoom,
    backToRoom: hosted?.back,
    onBegun: hosted?.gameBegun,
    wayOut: wayOut(params),
    record,
    version,
    filesKept,
    worker: ahead?.take(),
    readEarly: earlyAhead.take,
  };
  playing = true;
  try {
    window.result = await startSkirmish(engine, page, options, game);
  } finally {
    playing = false;
  }
  if (!window.result.error) return;
  const why = net || hosted ? null : wasm32Reason(window.result, arch, archParam(params));
  if (why) {
    trackWasm32Retry(why);
    return location.replace(wasm32Address(againAddress(location.href, { start: true })));
  }
  throw gameFailure(window.result, { hosting: hosted !== null });
}

// Tried again, a game whose files did not come, or whose page is of an older release, starts anew: a reload shows it as a past game.
function waysAgain({ kind }) {
  if (inRoom(params) || !["downloadFailed", "storageShort", "updated"].includes(kind)) return {};
  return { reload: () => location.assign(againAddress(location.href, { start: true })) };
}

// A new release is told only outside a game, since a reload would end it.
let playing = false;
startReleaseNotice({ quiet: () => playing });

try {
  const options = skirmishOptions(params);
  const past = params.get(GAME_PARAM);
  if (past) await showPast(past);
  else await playGame(options);
} catch (thrown) {
  const error = refusalProblem(thrown);
  endRoomGame(params);
  usage.failed(error);
  window.result = { ...window.result, error: error.message };
  const told = error instanceof PageProblem || error.shown; // on a card, or the loading screen
  status.textContent = told ? "" : `error: ${error.message}`;
  if (error instanceof PageProblem)
    showPageProblem(error, { leave: wayOut(params), ...waysAgain(error) });
}
