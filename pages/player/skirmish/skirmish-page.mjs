import { pageAddress } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { archParam } from "../../ui/engine-support.mjs";
import { pageFeedback } from "../../ui/page-feedback.mjs";
import { startReleaseNotice } from "../../ui/release-notice.mjs";
import { mountSiteFoot } from "../../ui/site-foot.mjs";
import { mountSiteNav } from "../../ui/site-nav.mjs";
import { mountThreadSetting } from "../../ui/thread-setting.mjs";
import { startUsage } from "../../usage/index.mjs";
import { factsOfRoom, factsOfSetup } from "../history/game-log.mjs";
import { gameStore } from "../history/game-store.mjs";
import { keepStorage } from "../replay/keep-storage.mjs";
import { requireSameRelease } from "../spectate/handover.mjs";
import { roomSetupAddress } from "../spectate/room-setup.mjs";
import { playerNameOf } from "../spectate/sync-warning.mjs";
import { PageProblem, refusalProblem, showPageProblem } from "../ui/page-problem.mjs";
import { navigationType } from "../ui/resume.mjs";
import { askDownload } from "../viewer/download-ask.mjs";
import { requireEngine } from "../viewer/engine-problems.mjs";
import { gameEngine } from "./barb-engine.mjs";
import { choicesFrom, rememberChoices, startsAtOnce } from "./choices.mjs";
import { gameFailure, wasm32Address, wasm32Reason } from "./game-failure.mjs";
import { againAddress, GAME_PARAM, gameAddress, newGameId } from "./game-record.mjs";
import { headingOfSetup } from "./load-heading.mjs";
import { endRoomGame, inRoom, netGameFrom, roomHostFrom, wayOut } from "./net-game.mjs";
import { runsCheck, skirmishOptions } from "./options.mjs";
import { archSetup, chosenSetup, preparedStart } from "./page-start.mjs";
import {
  answerRunning,
  pastGameText,
  reloadedInLoad,
  runsElsewhere,
  showPastGame,
} from "./past-game.mjs";
import { needsBarb } from "./setup.mjs";
import { askSetup } from "./setup-card.mjs";
import { startSkirmish } from "./skirmish.mjs";
import { kindOf, trackKind, trackWasm32Retry } from "./usage-events.mjs";
import { startRequest } from "./worker-request.mjs";

const params = new URLSearchParams(location.search);
const status = document.getElementById("status");
const page = { canvas: document.querySelector("canvas"), status };
const usage = startUsage("engine"); // a no-op unless the site has usage statistics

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

// The card is skipped with start=1 or a check.
async function ownSetup(options, start) {
  const atOnce = startsAtOnce(params) || runsCheck(options);
  status.textContent = "";
  const ask = (choices, card) =>
    withSiteNav((site) =>
      askSetup(document.body, choices, { ...card, openRoom: roomOpener(site) }),
    );
  const choices = choicesFrom(params);
  const chosen = await chosenSetup(start, params, { choices, ask: atOnce ? null : ask });
  rememberChoices(chosen.choices);
  return chosen;
}

async function playGame(options) {
  if (inRoom(params)) requireSameRelease((await readSite(location.href)).release);
  const start = await preparedStart(params, options);
  const { manifest, barbManifest, barb, origins, source, thumbs, home } = start;
  const { version, light, release, arch, filesKept, earlyAhead, ahead } = start;
  const net = netGameFrom(params, globalThis, source);
  const hosted = roomHostFrom(params);
  trackKind(kindOf({ net, hosted })).catch(() => {}); // no digest outside a secure context
  const chosen = hosted || net ? null : await ownSetup(options, start);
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
