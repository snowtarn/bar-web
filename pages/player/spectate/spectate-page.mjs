// The lobby page: BAR's lobby through the relay, with lists to join or watch battles and a way to
// create rooms. Games open in a frame so the lobby stays logged in.
// Parameters for tests, after login. The others go on to the viewer or the skirmish page.
//   pick=first|<id>   watch a battle at once
//   create=1          create a room at once
//   engine=<version>  our rooms run that engine version, with manager= naming a cluster that has it

import { pagesOf } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { element } from "../../ui/dom.mjs";
import { pageFeedback } from "../../ui/page-feedback.mjs";
import { startReleaseNotice } from "../../ui/release-notice.mjs";
import { mountSiteFoot } from "../../ui/site-foot.mjs";
import { mountSiteNav } from "../../ui/site-nav.mjs";
import { mountThreadSetting } from "../../ui/thread-setting.mjs";
import { startUsage } from "../../usage/index.mjs";
import { track } from "../../usage/track.mjs";
import {
  CREATE_STEPS,
  JOIN_STEPS,
  listKey,
  ORDERS,
  REJOIN_STEPS,
  roomRowOf,
  rowOf,
  STEPS,
  shownBattles,
  splitBattles,
  stepStates,
} from "./battle-list.mjs";
import { connectionPanel } from "./connection-panel.mjs";
import { freshBuild } from "./fresh-build.mjs";
import { createGameFrame } from "./game-frame.mjs";
import { listMaps } from "./list-maps.mjs";
import { connectLobby, passwordHash, sessionKeeper } from "./lobby-client.mjs";
import { lobbyEngines } from "./lobby-engines.mjs";
import {
  checkedLogin,
  endOfLogin,
  forgetLogin,
  forgetSessionLogin,
  keepSessionLogin,
  loginProblem,
  loginReason,
  loginRetryMs,
  refusedForGood,
  rememberedLogin,
  rememberLogin,
  sessionLogin,
} from "./login.mjs";
import { initialLogin, loginStep } from "./login-flow.mjs";
import { leaveOnGone } from "./page-gone.mjs";
import { recordOf, rejoinOffer, rejoinPlan, rejoinStore, releaseWait, watches } from "./rejoin.mjs";
import { connectionShown, LIVE_CONTENT, relayFromAddress, storedRelay } from "./relay-client.mjs";
import { pictureOf } from "./room-minimap.mjs";
import { mountRoom } from "./room-panel.mjs";
import { asksPassword, mountRoomView } from "./room-view.mjs";
import { createRoomWarmer } from "./room-warmer.mjs";
import { afterGame, stepOutcome } from "./step-outcome.mjs";
import { stepTaker } from "./step-taker.mjs";
import {
  framedSkirmishAddress,
  framedViewerAddress,
  onlinePages,
  withEngine,
} from "./viewer-link.mjs";

const LIST_MS = 2000; // reads are local, no request behind them
const STATE_MS = 1000;
const AFTER_GAME_TRIES = 20; // STATE_MS apart
const ROOM_MS = 500; // how soon a chat line shows
const CLOCK_MS = 1000;
const ALIVE_MS = 3000;
const RELOGINS = 3; // tries for a login refused for a while (login.mjs loginRetryMs)
const TITLE = "Lobby";
const REJOIN_FAILED = "Could not rejoin the game";

const params = new URLSearchParams(location.search);
startUsage("engine"); // the engine pages' usage name
track("page_kind", { kind: "online" });
const site = await readSite(location.href);
const engines = lobbyEngines(site, location.href, globalThis.fetch, params.get("engine")); // asked once, awaited by each login
engines.catch(() => {}); // the login that awaits it reports the failure
const pages = onlinePages(location.href, site);
const addresses = pagesOf(new URLSearchParams(), location.href, site);
// map pictures live beside the data host's replay list
const thumbsOf = (list) => new URL("thumbs/", list).href;
const thumbs = thumbsOf(addresses.list);
const rowMap = listMaps((map) => pictureOf(map, { thumbs: addresses.lists.map(thumbsOf) }));
const byId = (id) => document.getElementById(id);
const view = {
  battles: byId("battles"),
  rooms: byId("rooms"),
  lists: byId("lists"),
  joining: byId("joining"),
  problem: byId("problem"),
  title: document.querySelector("h1"),
  play: byId("play"),
  create: byId("create-room"),
  createPublic: byId("create-public-room"),
  account: byId("account"),
  accountName: byId("account-name"),
  logout: byId("logout"),
  login: byId("login"),
  relogin: byId("relogin"),
  loginProblem: byId("login-problem"),
  search: byId("search"),
  order: byId("order"),
};
const timers = {};
const frame = createGameFrame(() => backFromGame(), { release: site.release });
// logged out while the release is asked, there is no step left to reload for
const build = freshBuild({ own: site.release, playing: () => frame.isOpen() || lobby === null });
startReleaseNotice({ quiet: frame.isOpen });
const warming = createRoomWarmer(site);
const roomView = mountRoomView(byId("room-view"), { thumbs });
let lobby = null;
let roomPanel = null;
let lastRun = null; // the room after its game goes on with these options
let joinProgress = null;
let current = { battles: [], readAt: 0 };
let lastAnswer = null; // redrawn when the search or order changes
let shown = "";
let joinPassword = null;
const rejoins = rejoinStore();
let login = initialLogin();
window.spectate = { phase: "list" }; // what a test reads

const panel = connectionPanel(
  {
    form: byId("connection"),
    state: byId("connection-state"),
    fields: [...document.querySelectorAll(".connection-field")],
    address: byId("connection-address"),
    save: byId("connection-save"),
    change: byId("connection-change"),
  },
  () => location.reload(),
);

const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}.`;

function problem(text) {
  view.problem.hidden = !text;
  view.problem.textContent = text ?? "";
}

function button(text, onclick, className = "") {
  const e = element("button", { type: "button", textContent: text, className });
  e.onclick = onclick;
  return e;
}

function rowElement(row, action, extra = []) {
  const props = { className: `battle ${row.joinable ? "" : "refused"}` };
  return element("li", row.engine ? { ...props, dataset: { engine: row.engine } } : props, [
    rowMap(row.map),
    element("div", {}, [
      element("div", { className: "title", textContent: row.title }),
      element("div", { className: "detail", textContent: row.where }),
      element("div", { className: "detail", textContent: row.who }),
    ]),
    ...extra,
    row.joinable ? action : element("span", { className: "note", textContent: row.reason }),
  ]);
}

function battleElement(battle) {
  const row = rowOf(battle);
  const time = element("span", {
    className: `time ${battle.gameSeconds === undefined ? "unknown" : ""}`,
    textContent: row.time,
    title: battle.gameSeconds === undefined ? "Running since before you logged in" : "Game time",
  });
  time.dataset.battle = String(battle.id);
  return rowElement(
    row,
    button(asksPassword(battle) ? "Watch…" : "Watch", () => watchRunning(battle)),
    [time],
  );
}

const joinStep = (battle, password, spectator = false) => ({
  action: "join",
  battle: battle.id,
  password,
  spectator,
});

// Dimmed and out of reach. The list may be redrawn meanwhile, so not its buttons one by one.
function showPending(pending) {
  view.play.inert = pending;
  view.lists.inert = pending;
}

const take = stepTaker({
  reloadsFor: build.reloadsFor,
  session: () => lobby,
  perform,
  onPending: showPending,
});

function perform(step) {
  if (step.action === "create") return createRoom({ public: step.public });
  if (step.action === "rejoin") return goBack();
  const battle = current.battles.find((b) => b.id === step.battle);
  if (!battle) return problem("That battle has ended.");
  return joinRoom(battle, step.password, { spectator: step.spectator });
}

const listAge = () => (performance.now() - current.readAt) / 1000;

// Watch skips the room's view unless a password is needed.
function watchRunning(battle) {
  const watch = (password) => take(joinStep(battle, password, true));
  if (!asksPassword(battle)) return watch(undefined);
  roomView.open(battle, [{ text: "Watch", run: watch }], listAge());
}

function viewRoom(battle) {
  roomView.open(battle, [
    { text: "Join as player", run: (password) => take(joinStep(battle, password)) },
    {
      text: "Join as spectator",
      quiet: true,
      run: (password) => take(joinStep(battle, password, true)),
    },
  ]);
}

function roomElement(battle) {
  const row = roomRowOf(battle);
  const item = rowElement(
    row,
    button("Join…", () => viewRoom(battle)),
    [element("span")],
  );
  if (battle.ours === true) item.dataset.ours = "";
  return item;
}

function showPlay() {
  view.create.onclick = () => take({ action: "create" });
  view.createPublic.onclick = () => take({ action: "create", public: true });
  view.play.hidden = false;
}

function filled(list, items, empty) {
  list.replaceChildren(...(items.length > 0 ? items : [element("li", { textContent: empty })]));
}

const wanted = () => ({ search: view.search.value, order: view.order.value });

function showList(answer) {
  lastAnswer = answer;
  current = {
    battles: answer.battles,
    readAt: performance.now(),
  };
  showPlay();
  const battles = shownBattles(answer.battles, wanted());
  const key = `${listKey(battles)}|${view.search.value}`;
  if (key === shown) return;
  shown = key;
  const { running, rooms } = splitBattles(battles);
  const none = view.search.value.trim() ? "Nothing matches the search." : null;
  filled(view.battles, running.map(battleElement), none ?? "No battle is running right now.");
  filled(view.rooms, rooms.map(roomElement), none ?? "No open room right now.");
  window.spectate = { phase: "list", battles: running.length, rooms: rooms.length };
}

function tickClocks() {
  const elapsed = listAge();
  for (const battle of current.battles.filter((b) => b.running))
    view.battles
      .querySelector(`.time[data-battle="${battle.id}"]`)
      ?.replaceChildren(rowOf(battle, elapsed).time);
}

async function refreshList() {
  try {
    showList(await lobby.battles());
    problem(null);
  } catch (error) {
    problem(sentence(error.message));
  }
}

function startList(ms) {
  view.lists.hidden = false;
  clearInterval(timers.list);
  timers.list = setInterval(refreshList, ms);
  timers.clock ??= setInterval(tickClocks, CLOCK_MS);
  return refreshList();
}

function showSteps(heading, state, list, extra = [], seconds = 0) {
  const steps = stepStates(state.phase, list, seconds).map((s) =>
    element("li", { className: s.state, textContent: s.text }),
  );
  const progress = state.progress
    ? [element("p", { className: "progress", textContent: state.progress })]
    : [];
  view.joining.replaceChildren(
    element("h2", { textContent: heading }),
    element("ol", {}, steps),
    ...progress,
    ...extra,
  );
}

// `again` offers another try, where one may help.
function showFailure(error, { failure, again }) {
  view.joining.replaceChildren(
    element("h2", { textContent: failure }),
    element("p", { textContent: error }),
    ...(again ? [button("Try again", again), " "] : []),
    button("Back to the list", backToList, again ? "quiet" : ""),
  );
  window.spectate = { phase: "failed", error };
}

function leaveList(title) {
  clearInterval(timers.list);
  view.lists.hidden = true;
  view.play.hidden = true;
  view.title.textContent = title;
  view.joining.hidden = false;
}

// Back to the room the lobby keeps us in, followed as the run that went into it, else the list.
async function backFromGame() {
  for (let tries = 0; tries < AFTER_GAME_TRIES; tries++) {
    const state = lobby === null ? null : await lobby.state().catch(() => null);
    const next = afterGame(state);
    if (next === "room" && lastRun) return run(lastRun.title, () => state, ...lastRun.rest);
    if (next !== "wait") break;
    await new Promise((resolve) => setTimeout(resolve, STATE_MS));
  }
  backToList();
}

function backToList() {
  rejoins.forget();
  view.title.textContent = TITLE;
  view.joining.hidden = true;
  shown = "";
  startList(LIST_MS);
  window.spectate = { phase: "list" };
}

// Shows the steps until the lobby reaches `goal`. Null after a failure, which is shown.
async function follow(request, options) {
  const began = Date.now();
  const told = (result) =>
    track("battle", {
      action: options.action,
      result,
      seconds: Math.round((Date.now() - began) / 1000),
    });
  try {
    const { state, result } = await followSteps(request, options);
    told(result);
    return state;
  } catch (error) {
    told("failed");
    throw error;
  }
}

async function followSteps(request, options) {
  const { goal, steps, heading, extra = () => [] } = options;
  let state = await request;
  let phase = state.phase;
  let since = Date.now(); // when this page saw the phase begin
  for (let outcome = stepOutcome(state, goal); outcome !== "there"; ) {
    if (outcome === "ended") return { state: null, result: "ended" }; // loggedOut showed why
    if (outcome === "left") {
      backToList();
      return { state: null, result: "left" };
    }
    if (outcome === "failed") {
      showFailure(state.error ?? `it ended before it began (${state.ended ?? "?"})`, options);
      return { state: null, result: "failed" };
    }
    if (state.phase !== phase) [phase, since] = [state.phase, Date.now()];
    joinProgress = state.progress ?? null;
    view.joining.hidden = state.phase === "room"; // the room's panel shows instead
    if (state.phase === "room") view.title.textContent = TITLE;
    showSteps(heading, state, steps, extra(state), (Date.now() - since) / 1000);
    window.spectate = { phase: state.phase, room: state.room };
    await new Promise((resolve) => setTimeout(resolve, STATE_MS));
    state = lobby === null ? null : await lobby.state();
    outcome = stepOutcome(state, goal);
  }
  showSteps(heading, state, steps);
  window.spectate = { phase: goal };
  return { state, result: "ready" };
}

// `framed`: an address, or a function of the state.
async function run(title, request, options, framed) {
  lastRun = { title, rest: [options, framed] };
  leaveList(title);
  try {
    const state = await follow(request(), options);
    if (!state) return;
    const inFrame = typeof framed === "function" ? framed(state) : framed;
    warming.stop(); // from here the game downloads what it lacks itself
    const game = lobby.gameOf(state.route);
    frame.open(withEngine(inFrame, game?.battle?.engine), game, lobby);
    window.spectate = { phase: "framed", route: state.route };
    if (options.goal === "armed") await followStart(options);
  } catch (error) {
    showFailure(error.message, options);
  }
}

// The engine loads while the autohost is asked to start. If it does not start, close the frame:
// the engine would wait for a game server that never comes.
async function followStart(options) {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, STATE_MS));
    if (!frame.isOpen() || lobby === null) return;
    const state = await lobby.state().catch(() => undefined);
    const outcome = state === undefined ? "on" : stepOutcome(state, "playing");
    if (outcome === "on") continue;
    if (outcome === "failed") {
      frame.close();
      view.joining.hidden = false;
      showFailure(state.error ?? "the game did not start", options);
    }
    return;
  }
}

function watchBattle(battle) {
  joinPassword = null;
  return run(
    "Joining",
    () => lobby.spectate(battle.id),
    {
      action: "watch",
      goal: "ready",
      steps: STEPS,
      heading: battle.title,
      failure: "Could not spectate",
    },
    framedViewerAddress(location.href, pages),
  );
}

// A private room has a password. A public one shows in BAR's battle list.
function createRoom({ public: open = false } = {}) {
  joinPassword = null;
  return run(
    open ? "Creating a public room" : "Creating a room",
    () => lobby.create({ public: open }),
    {
      action: "create",
      goal: "armed",
      steps: CREATE_STEPS,
      heading: "Your room",
      failure: "Could not create a room",
    },
    framedSkirmishAddress(location.href, pages, {}),
  );
}

// `owner`: our own room, back after a reload. The lobby knows our own room's password.
// The frame's page depends on whether the room has us as a player when the game starts.
function joinRoom(battle, given = undefined, { spectator = false, owner = false, again } = {}) {
  const ours = battle.ours === true || owner;
  const password = given ?? null;
  if (battle.passworded && !ours && !password) return; // the room's view asks for it
  joinPassword = password;
  return run(
    spectator ? "Joining as a spectator" : "Joining as a player",
    () => lobby.join(battle.id, password ?? undefined, { spectator, owner }),
    {
      action: spectator ? "spectate" : "join",
      goal: owner ? "armed" : "ready",
      steps: JOIN_STEPS,
      heading: battle.title,
      failure: "Could not join the room",
      again,
    },
    seatAddress,
  );
}

// The page for our seat in the room's game: a spectator's or a player's.
function seatAddress(state) {
  return state.room?.player === false
    ? framedViewerAddress(location.href, pages)
    : framedSkirmishAddress(location.href, pages, {});
}

// No "!joinas spec": the autohost gives the game server our new script password. The server
// resends the game from its start and the engine catches up.
function rejoinGame(battle, record) {
  joinPassword = record.password ?? null;
  const ours = record.kind === "own";
  const framed =
    record.kind === "spectate" ? framedViewerAddress(location.href, pages) : seatAddress;
  return run(
    "Rejoining",
    () => lobby.rejoin(battle.id, { password: record.password, ours }),
    {
      action: "rejoin",
      goal: "ready",
      steps: REJOIN_STEPS,
      heading: battle.title,
      failure: REJOIN_FAILED,
      again: goBackAgain,
    },
    framed,
  );
}

// Waits until the game server takes our name back. False when the user chose the list instead.
async function untilReleased(record, battle) {
  leaveList("Rejoining");
  let cancelled = false;
  const cancel = button("Back to the list instead", () => {
    cancelled = true;
    backToList();
  });
  window.spectate = { phase: "rejoining", battle: battle.id };
  for (let wait = releaseWait(record); wait > 0 && !cancelled; wait = releaseWait(record)) {
    const seconds = Math.ceil(wait / 1000);
    view.joining.replaceChildren(
      element("h2", { textContent: battle.title }),
      element("p", {
        textContent: `Back in game in ${seconds} s`,
      }),
      cancel,
    );
    await new Promise((resolve) => setTimeout(resolve, Math.min(wait, CLOCK_MS)));
  }
  return !cancelled;
}

// Offers the battle the page was in. The user chooses to go back, the page never does.
function offerRejoin() {
  byId("rejoin-offer")?.remove();
  const record = rejoins.pending(lobby.user);
  const battle = record && current.battles.find((b) => b.id === record.battle);
  const offer = rejoinOffer(rejoinPlan(record, battle), battle);
  if (!offer) return rejoins.forget();
  const shown = element("div", { id: "rejoin-offer" }, [
    element("p", { textContent: offer.text }),
    button(offer.action, () => {
      shown.remove();
      take({ action: "rejoin" });
    }),
    button(
      "Not now",
      () => {
        shown.remove();
        rejoins.forget();
      },
      "quiet",
    ),
  ]);
  view.lists.prepend(shown);
}

const goBackAgain = () => take({ action: "rejoin" });

// Into the battle kept, as the lobby lists it now: the page's own list stands still off the list.
async function goBack() {
  const session = lobby;
  const record = rejoins.pending(session.user);
  const { battles } = await session.battles();
  const battle = record && battles.find((b) => b.id === record.battle);
  const plan = rejoinPlan(record, battle);
  if (!plan) {
    rejoins.forget();
    leaveList("Rejoining");
    return showFailure("That battle has ended.", { failure: REJOIN_FAILED });
  }
  if (record.startedAt) lobby.knowStart(battle.id, record.startedAt);
  if (plan === "room")
    return joinRoom(battle, record.password, {
      spectator: record.spectator === true,
      owner: record.owner === true,
      again: goBackAgain,
    });
  if ((await untilReleased(record, battle)) && lobby === session) rejoinGame(battle, record);
}

// The lobby keeps our private room's password in this tab.
function ourRoomPassword(host) {
  const kept = sessionKeeper().load();
  return kept?.instance === host ? kept.password : undefined;
}

async function keepAlive() {
  const state = await lobby?.state?.().catch(() => null);
  const record = recordOf(state, rejoins.pending(lobby?.user));
  if (!record) return;
  const password = record.owner ? ourRoomPassword(state.battle.host) : joinPassword;
  rejoins.save({ user: lobby.user, ...record, ...(password ? { password } : {}) });
}

const onPageGone = () => leaveOnGone(rejoins, lobby);

function pickAtOnce() {
  if (params.get("create") === "1") return createRoom();
  const wantedBattle = params.get("pick");
  if (!wantedBattle) return;
  const joinable = current.battles.filter((b) => b.running && b.joinable);
  const battle =
    wantedBattle === "first" ? joinable[0] : joinable.find((b) => String(b.id) === wantedBattle);
  if (battle) watchBattle(battle);
  else problem(`no battle to pick for pick=${wantedBattle}`);
}

function listTools() {
  view.order.replaceChildren(
    ...Object.entries(ORDERS).map(([value, { label }]) =>
      element("option", { value, textContent: label }),
    ),
  );
  const redraw = () => {
    shown = "";
    if (lobby && lastAnswer) showList(lastAnswer);
  };
  view.search.oninput = redraw;
  view.search.form.onsubmit = (event) => event.preventDefault(); // Enter only searches
  view.order.onchange = redraw;
}

// The password itself is never kept, only its hash (login.mjs).
function showLogin(relay, reason = null) {
  view.relogin.hidden = true;
  view.account.hidden = true;
  view.lists.hidden = true;
  view.play.hidden = true;
  view.login.hidden = false;
  view.loginProblem.hidden = !reason;
  view.loginProblem.textContent = reason ?? "";
  const form = view.login;
  form.onsubmit = async (event) => {
    event.preventDefault();
    let typed;
    try {
      typed = checkedLogin(form.elements.username.value, form.elements.password.value);
    } catch (error) {
      return showLogin(relay, error.message);
    }
    const account = { user: typed.user, hash: passwordHash(typed.password) };
    form.elements.password.value = "";
    await logIn(relay, account, byId("login-remember").checked).catch((error) =>
      loginFailed(relay, error),
    );
  };
}

// The form's words are ours, so an error of the page itself goes to the console.
function loginFailed(relay, error) {
  if (loginReason(error) === "page_error") console.error(error);
  showLogin(relay, loginProblem(error));
}

// Downloads a room's game while we wait in it: from BAR's live store, then the site's.
async function warmGame(battle) {
  const state = await lobby?.state().catch(() => null);
  const fallbacks = [addresses.content, ...(addresses.contentFallbacks ?? [])];
  warming.warm(battle, { content: LIVE_CONTENT, fallbacks }, { lobbyPlayer: !watches(state) });
}

// Retries a login refused for a while, such as BAR's flood protection after a reload, after the
// wait the lobby asks for. `wanted()` turns false once the user stopped this login.
async function connected(relay, account, waiting = () => {}, wanted = () => true) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await connectLobby(relay, account, frame, await engines, {
        ...(params.get("manager") ? { manager: params.get("manager") } : {}),
        onPrepared: warmGame,
      });
    } catch (error) {
      const wait = loginRetryMs(error.message);
      if (attempt >= RELOGINS || wait === null || !wanted()) throw error;
      waiting(Math.ceil(wait / 1000));
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

// True when the event's attempt was dropped.
function loginEvent(event) {
  const { state, drop } = loginStep(login, event);
  login = state;
  return drop;
}

// An attempt stopped or replaced meanwhile changes nothing when it answers.
async function logIn(relay, account, remember, kept = false) {
  view.loginProblem.hidden = true;
  byId("login-submit").disabled = true;
  loginEvent({ type: "start", user: account.user, kept });
  const { attempt } = login;
  const wanted = () => login.name === "logging-in" && login.attempt === attempt;
  const waiting = (seconds) => {
    if (!loginEvent({ type: "wait", attempt, seconds })) showRelogin(relay, account.user, seconds);
  };
  let connection;
  try {
    connection = await connected(relay, account, waiting, wanted);
  } catch (error) {
    if (loginEvent({ type: "failed", attempt, reason: error.message })) return;
    track("login", { ok: false, kept, reason: loginReason(error) });
    throw error;
  } finally {
    byId("login-submit").disabled = false;
  }
  if (loginEvent({ type: "done", attempt })) return connection.logout();
  lobby = connection;
  track("login", { ok: true, kept, reason: "none" });
  if (remember) rememberLogin(account.user, account.hash);
  keepSessionLogin(account.user, account.hash);
  view.login.hidden = true;
  view.relogin.hidden = true;
  view.account.hidden = false;
  view.accountName.textContent = `Logged in as ${lobby.user}`;
  view.logout.onclick = () => logOut(relay);
  lobby.ended.then((reason) => loggedOut(relay, reason));
  window.onlineLobby = { user: lobby.user }; // what a test reads (never the login)
  showRoomPanel();
  clearInterval(timers.alive);
  timers.alive = setInterval(keepAlive, ALIVE_MS);
  await startList(LIST_MS);
  const interrupted = build.interrupted();
  if (interrupted) return perform(interrupted);
  offerRejoin();
  pickAtOnce();
}

function showRoomPanel() {
  roomPanel = mountRoom(byId("room-chat"), lobby, {
    thumbs,
    progress: () => joinProgress,
    onLeave: async () => backToList(),
  });
  clearInterval(timers.room);
  timers.room = setInterval(roomPanel.update, ROOM_MS);
}

function hideRoomPanel() {
  clearInterval(timers.room);
  roomPanel?.clear();
  roomPanel = null;
}

async function logOut(relay) {
  loginEvent({ type: "logout" });
  forgetLogin();
  forgetSessionLogin();
  rejoins.forget();
  clearInterval(timers.alive);
  hideRoomPanel();
  const ending = lobby;
  lobby = null;
  frame.close();
  await ending?.logout();
  showLogin(relay);
}

// The relay or BAR's lobby closed the connection.
function loggedOut(relay, reason) {
  if (lobby === null) return;
  loginEvent({ type: "ended", reason });
  track("disconnect", { kind: "lobby" });
  const end = endOfLogin(reason, lobby.loggedOutByServer());
  lobby = null;
  hideRoomPanel();
  frame.close();
  clearInterval(timers.list);
  clearInterval(timers.alive);
  view.title.textContent = TITLE;
  view.joining.hidden = true;
  showLogin(relay, end.text);
  if (end.comeBack && wentWhileAway()) comeBackWhenShown(relay);
}

// A phone suspends a background page and its lobby connection. An end seen while hidden, or soon
// after showing again, is the background's.
const AWAY_MS = 15_000;
let shownAt = 0;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) shownAt = Date.now();
});
const wentWhileAway = () => document.hidden || Date.now() - shownAt < AWAY_MS;

// Logs in again with the kept login once shown, unless the user has logged in meanwhile.
function comeBackWhenShown(relay) {
  const kept = rememberedLogin() ?? sessionLogin();
  if (!kept) return;
  const back = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", back);
    if (login.name !== "out") return;
    showRelogin(relay, kept.user);
    logIn(relay, kept, rememberedLogin() !== null, true).catch((error) =>
      loginFailed(relay, error),
    );
  };
  document.addEventListener("visibilitychange", back);
  back();
}

function showRelogin(relay, user, wait = 0) {
  view.login.hidden = true;
  const text = wait > 0 ? `Logging in as ${user} in ${wait} s` : `Logging in as ${user}…`;
  const cancel = button(
    "Cancel",
    () => {
      loginEvent({ type: "cancel" });
      showLogin(relay);
    },
    "quiet",
  );
  view.relogin.replaceChildren(element("span", { textContent: text }), " ", cancel);
  view.relogin.hidden = false;
}

// Logs in at once with the remembered login, else this tab's after a reload.
async function startRelay() {
  const relay = storedRelay();
  panel.show(relay);
  const remembered = rememberedLogin();
  const kept = remembered ?? sessionLogin();
  addEventListener("pagehide", onPageGone);
  if (!kept) return showLogin(relay);
  view.login.elements.username.value = kept.user;
  byId("login-remember").checked = remembered !== null;
  view.login.onsubmit = (event) => event.preventDefault();
  showRelogin(relay, kept.user);
  await logIn(relay, kept, remembered !== null, true).catch((error) => {
    if (refusedForGood(error)) {
      forgetLogin();
      forgetSessionLogin();
    }
    loginFailed(relay, error);
  });
}

function chooseConnection() {
  try {
    relayFromAddress(params);
  } catch (error) {
    problem(sentence(error.message));
  }
  byId("connection").hidden = !connectionShown(params);
}

listTools();
const feedback = pageFeedback().open;
mountThreadSetting(mountSiteNav(document.body, { site, current: "online" }).slot, { feedback });
mountSiteFoot(document.querySelector("main"), { feedback });
chooseConnection();
await startRelay();
window.onlineReady = true; // what a test waits for
