// The page where a visitor's browser records replays for the site, game after game, from Start to
// Stop. It never starts by itself; only a reload for a newer page, in the middle of the work, goes on.

import { keepStorage } from "../player/replay/keep-storage.mjs";
import { pagesOf } from "../shared/page-addresses.mjs";
import { remember, stored } from "../shared/settings-store.mjs";
import { readSite } from "../shared/site-config.mjs";
import { siteEngines } from "../shared/site-engines.mjs";
import { pageStorage, tabStorage } from "../shared/storage.mjs";
import { engineDevice } from "../ui/engine-support.mjs";
import { pageFeedback } from "../ui/page-feedback.mjs";
import { mountSiteFoot } from "../ui/site-foot.mjs";
import { mountSiteNav } from "../ui/site-nav.mjs";
import { mountThreadSetting } from "../ui/thread-setting.mjs";
import { startUsage } from "../usage/index.mjs";
import { contributeApi } from "./api.mjs";
import { keepAwake } from "./awake.mjs";
import { countFinished, finishedGames, forgetToken, keepToken, tokenOf } from "./contributor.mjs";
import { gamesFor } from "./device.mjs";
import { playGame } from "./game-job.mjs";
import { becomeTheOne } from "./one-tab.mjs";
import { reloadOrWait, startedByReload } from "./reload.mjs";
import { Session } from "./session.mjs";
import { REFUSED } from "./texts.mjs";
import {
  showFinished,
  showNotice,
  showRefusal,
  showSleepTip,
  showToggle,
  showTotals,
  stateView,
} from "./view.mjs";

const STATUS_MS = 10 * 60_000;
// What a recording made by this page is a function of, as the site names it (pages/site/site-build.ts).
const RECORDING_KEY = globalThis.SITE_RECORDING_KEY ?? "";

startUsage("engine");
const site = await readSite(location.href);
const feedback = pageFeedback().open;
mountThreadSetting(mountSiteNav(document.body, { site }).slot, { feedback });
mountSiteFoot(document.querySelector("main"), { feedback });

const storage = pageStorage();
const api = contributeApi(site.contribute.api, { token: () => tokenOf(storage) });
const engine = siteEngines(site).find((version) => version.recorder);
const nameField = document.getElementById("name");
const toggle = document.getElementById("toggle");

let session = null;

async function refreshTotals() {
  try {
    showTotals(await api.status());
  } catch {
    // the numbers stay as they are
  }
}

async function join({ anew }) {
  if (anew) forgetToken(storage);
  if (tokenOf(storage)) return;
  const { token } = await api.join(nameField.value.trim());
  keepToken(token, storage);
}

const showJoined = () => {
  document.getElementById("name-field").hidden = tokenOf(storage) !== null;
};

function enginePlaces() {
  const {
    content,
    contentFallbacks: fallbacks,
    origins,
  } = pagesOf(new URLSearchParams(), location.href, site);
  const manifest = new URL(engine.recorder.manifest, location.href).href;
  return { manifest, source: { kind: "http", base: content, fallbacks }, origins };
}

function onFinished() {
  countFinished(storage);
  showFinished(finishedGames(storage));
  refreshTotals();
}

const makeSession = (games) =>
  new Session({
    api,
    join,
    wanted: { version: `${engine.version}/${RECORDING_KEY}`, ...games },
    play: (options) => playGame({ ...options, engine: enginePlaces() }),
    reload: () => reloadOrWait({ remember, stored, tab: tabStorage() }),
    onState: stateView(),
    onFinished,
  });

async function work(games) {
  const letGo = await becomeTheOne();
  if (!letGo) return showNotice(REFUSED.tab);
  const sleepWell = keepAwake();
  keepStorage(); // nobody waits for the browser's answer
  showNotice(null);
  showToggle({ on: true });
  session = makeSession(games);
  await session.run();
  session = null;
  sleepWell();
  letGo();
  showJoined();
}

async function start() {
  toggle.disabled = true; // until the browser has answered
  const games = await gamesFor(engineDevice(globalThis, { withIsolation: true }));
  toggle.disabled = false;
  if (games.reason) return showRefusal(REFUSED[games.reason]);
  await work(games);
}

function watchSleep() {
  addEventListener("pagehide", () => session?.stop());
  document.addEventListener("freeze", () => {
    session?.dropGame();
    if (session) showSleepTip();
  });
  if (document.wasDiscarded) showSleepTip();
}

async function open() {
  showFinished(finishedGames(storage));
  showJoined();
  watchSleep();
  refreshTotals();
  setInterval(refreshTotals, STATUS_MS);
  toggle.addEventListener("click", () => (session ? session.stop() : start()));
  const games = await gamesFor(engineDevice(globalThis, { withIsolation: true }));
  if (games.reason) return showRefusal(REFUSED[games.reason]);
  showToggle({ on: false });
  if (startedByReload({ tab: tabStorage() })) start();
}

open();
