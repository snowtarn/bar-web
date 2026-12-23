// Walks BAR online through a relay in Chrome on the host, as a visitor would: the login form (the
// account typed from this process's environment, BAR_LOBBY_NAME and BAR_LOBBY_PASSWORD, from
// `sops exec-env`; "remember me" left off, so the page keeps nothing of it), the lists, Watch… then Watch on a
// running battle, its room, Watch the game (the viewer in the online page's frame) (with --spectator-say TEXT: TEXT said to
// its spectators in the chat view, and seen come back), Leave; Create a room (our own private
// room on BAR's server), SimpleAI added to team 2, Start (the skirmish page in the frame), a few
// minutes, its way out; Log out. Pictures at
// each stop (the account's name covered first), the online page's state over time in
// status.jsonl. Holds the host-browser lock throughout. Nothing of the account is printed or
// written: the scrubbed page logs are kept only when they do not hold it.
// With --room --say TEXT the tour plays in our own room only: created, TEXT said in the room's
// chat and seen echoed, SimpleAI added, Start, and in the game TEXT typed into BAR's chat (Enter,
// the text, Enter) and seen in BAR's chat panel. It says nothing anywhere else.
// With --checklist (and --room) it walks the owner's room view instead of chatting: the map with
// its start boxes once created, SimpleAI added to team 2, moved to team 3, made Hard (BARb), removed, added again,
// Watching then Team 1 in the You card, the map changed (--map NAME, a map's name in skirmish/maps.mjs), Start, the
// game for --play-seconds, its way out (with --skip-play: Leave before Start); at each step the
// view's text and a picture, and the room's lobby lines (start boxes, statuses, script tags, the
// host's lines, scrubbed) in lobby-lines.txt. Its pictures of the game itself can show the
// account's name (BAR draws it).
// With --place the game against SimpleAI is started as a person starts it: a click on a spot in
// the player's start box, the mark seen, Ready, then the commander at the spot and alive ten
// seconds in (the skirmish page's ui.checkPlace, place-check.mjs). BAR's server drafts the start
// order, so this is where a player that never joins the draft shows.
// With --reload the page is reloaded in the watched battle and in the game against SimpleAI,
// --reload-after seconds into each: the page must log in by itself (the tab's session), go back
// into the same battle, and its engine catch up (game time noted); in the game, an order to the
// commander before and after the reload (ui.checkOrder) shows that our units obey.
// With --reload-list the page is reloaded once at the list, before anything else: it must log in
// by itself (the tab's session); what it shows meanwhile is pictured and timed.
// With --phone the page is a phone held sideways: --viewport (default 844x390) at 3 device pixels
// per CSS pixel, a coarse pointer and touch events (phone/touch.ts), and the engine build the
// page picks by itself unless --wasm asks for one (32 or 64: the viewer's wasm=). After the watch
// the interface's chat view, the battle's chat on a phone, is opened and pictured (watch-chat).
// With --cpu-throttle N the page's processor is N times slower (Chrome's CPU throttling), to see
// a slow phone's engine against a live battle.
// CHECK_SITE_HEADERS (a JSON object, from the environment) adds a host's login (Access's check
// token) to requests to the page's own origin only (login-headers.ts). A relay on loopback gets
// the site Chrome's Local Network Access permission first (local-network.ts).
//
// Each watch or play ends with the engine's log (engine-<step>.txt, scrubbed).
// Each watch sample also has the engine's frame and its sleep counters (sleeps skipped and taken
// while catching up: engine/recoil/wasm/SleepSkip.cpp), so catch-up can be timed from status.jsonl.
// --order picks the battle list's order before Watch (spectators, size or age: battle-list.mjs).
// --engine VERSION watches the first battle on that engine version (the row's data-engine).
// --min-age MIN waits at the list (up to MIN + 30 minutes) until a battle the page saw start has
// run MIN minutes, and watches the one running longest: a late join (the page knows a battle's
// age only when it saw it start).
//
// Usage: node src/online-tour.ts --url ONLINE_PAGE --relay RELAY --out DIR [--viewport WxH]
//        [--watch-seconds N] [--order spectators|size|age] [--min-age MIN] [--engine VERSION]
//        [--play-seconds N]
//        [--skip-watch] [--skip-play]
//        [--spectator-say TEXT] [--room --say TEXT | --room --checklist [--map NAME]] [--reload [--reload-after N]] [--place]
//        [--reload-list] [--build ID]
//        [--phone [--wasm 32|64]] [--public] [--cpu-throttle N]
//   --url    the online page (e.g. https://bar-dev.snowtarn.dev/online)
//   --relay  the relay the page uses (kept in the page's storage, e.g. http://localhost:8095)
//   --public our room is a public one ("Create public game": listed in BAR's battle list, open
//            to anyone) instead of a private one
//   --build  status.jsonl starts with the site's build; with this, the tour waits for the site to
//            serve that build (its start, such as the commit) and fails if it does not
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Browser, Frame, Page } from "playwright-core";
import { emulate, Fingers } from "../phone/touch.ts";
import { connectHost } from "./browser.ts";
import { hostBrowserLockPath, hostCdpUrl } from "./config.ts";
import { listSeconds } from "./list-time.ts";
import { allowLocalNetwork, isLoopback } from "./local-network.ts";
import { acquireHostLock } from "./lock.ts";
import { sendLogin } from "./login-headers.ts";
import { extraHeaders } from "./origins.ts";
import { whilePageMoves } from "./page-watch.ts";
import { tourBuild } from "./tour-build.ts";

const LAPTOP_VIEWPORT = "1440x900";
const PHONE_VIEWPORT = "844x390";

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    relay: { type: "string" },
    out: { type: "string" },
    viewport: { type: "string" },
    phone: { type: "boolean", default: false },
    "cpu-throttle": { type: "string" },
    wasm: { type: "string" },
    "watch-seconds": { type: "string", default: "90" },
    order: { type: "string" },
    engine: { type: "string" },
    "min-age": { type: "string" },
    "play-seconds": { type: "string", default: "150" },
    "skip-watch": { type: "boolean", default: false },
    "skip-play": { type: "boolean", default: false },
    map: { type: "string" },
    room: { type: "boolean", default: false },
    public: { type: "boolean", default: false },
    say: { type: "string" },
    "spectator-say": { type: "string" },
    checklist: { type: "boolean", default: false },
    reload: { type: "boolean", default: false },
    place: { type: "boolean", default: false },
    "reload-after": { type: "string", default: "45" },
    "reload-list": { type: "boolean", default: false },
    build: { type: "string" },
  },
});
const user = process.env.BAR_LOBBY_NAME ?? "";
const password = process.env.BAR_LOBBY_PASSWORD ?? "";
if (!values.url || !values.relay || !values.out || !user || !password) {
  console.error(
    "usage: online-tour.ts --url PAGE --relay RELAY --out DIR (BAR_LOBBY_NAME, BAR_LOBBY_PASSWORD set)",
  );
  process.exit(2);
}
const out = values.out;
mkdirSync(out, { recursive: true });
const viewport = values.viewport ?? (values.phone ? PHONE_VIEWPORT : LAPTOP_VIEWPORT);
const [width, height] = viewport.split("x").map(Number) as [number, number];
const secrets = [user, password, process.env.BAR_LOBBY_USERNAME ?? ""].filter(Boolean);
const scrub = (text: string) =>
  secrets
    .reduce((t, s) => t.replaceAll(s, "<account>"), text)
    .replace(/password=\S+/gi, "password=<room>");

// The page's size: a phone held sideways (touch, 3 device pixels per CSS pixel) or a window.
async function screenSize(page: Page): Promise<void> {
  await throttle(page);
  if (!values.phone) return page.setViewportSize({ width, height });
  const cdp = await page.context().newCDPSession(page);
  await emulate(page, cdp, { width, height, touch: true, scale: 3 });
  fingers = new Fingers(cdp);
}

let fingers: Fingers | null = null; // the phone's touches (--phone)

// The page's processor slowed down N times (--cpu-throttle N).
async function throttle(page: Page): Promise<void> {
  const rate = Number(values["cpu-throttle"] ?? 1);
  if (rate <= 1) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
}

// On a phone the interface's chat view is the battle's chat: a tap shows the bar, its Chat button
// opens the view (pictured, its lines and typing line noted), which then closes. Nothing is typed:
// the battle is not ours.
async function openPhoneChat(page: Page, finger: Fingers): Promise<void> {
  const frame = gameFrame(page);
  await finger.tap([width * 0.5, height * 0.6]);
  await seconds(0.5);
  const box = await frame.locator("#bar button.chat").boundingBox();
  if (!box) throw new Error("the bar's chat button is not shown");
  await finger.tap([box.x + box.width / 2, box.y + box.height / 2]);
  await frame.locator("#chat .say input").waitFor({ timeout: 10_000 });
  note("watch-chat", {
    lines: await frame.locator("#chat .lines li").count(),
    typing: await frame.locator("#chat .say input").getAttribute("placeholder"),
    panels: await frame.evaluate(() => Boolean((window as GameGlobals).panels)), // its channel
  });
  await shot(page, "watch-chat");
  await frame.locator("#chat .handle").click();
}

// --spectator-say: TEXT written in the chat view's typing line (a watched battle's line goes to its
// spectators, we among them), and our own line seen come back in the battle's chat (ui.liveChat).
// The chat view is opened from the bar's chat button (a tap on a phone).
async function sayToSpectators(page: Page, text: string): Promise<void> {
  const frame = gameFrame(page);
  const input = frame.locator("#chat .say input");
  if (!(await input.isVisible().catch(() => false))) {
    if (fingers) await fingers.tap([width * 0.5, height * 0.6]);
    else await page.mouse.move(width * 0.5, height * 0.9);
    await seconds(0.5);
    await frame.locator("#bar button.chat").click();
  }
  await input.waitFor({ timeout: 10_000 });
  await input.fill(text);
  await input.press("Enter");
  const seen = await frame
    .waitForFunction(
      (said) => (window as GameGlobals).ui?.liveChat?.some((l) => l.text.includes(said)),
      text,
      { timeout: 60_000 },
    )
    .then(() => true)
    .catch(() => false);
  note("spectator-said", { seen, chat: await chatShown(frame) });
  await shot(page, "spectator-said");
  if (!seen) throw new Error("our own line to the spectators did not come back");
}

// The online page's address, with the engine build asked for (--wasm).
function tourUrl(): string {
  const url = new URL(values.url as string);
  if (values.wasm) url.searchParams.set("wasm", values.wasm);
  return url.href;
}

const seconds = (n: number) => new Promise((resolve) => setTimeout(resolve, n * 1000));
const note = (kind: string, data: object = {}) =>
  appendFileSync(
    join(out, "status.jsonl"),
    `${scrub(JSON.stringify({ t: new Date().toISOString(), kind, ...data }))}\n`,
  );

// The account's names as the pages may show them (the login name, the lobby's name for it).
const names = [user, process.env.BAR_LOBBY_USERNAME ?? ""].filter(Boolean);

// A picture with the account's name covered wherever a page or its frames show it as text (the
// online page's header, the viewer's spectator list); the names go to the browser only.
async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => {
    const shown = document.getElementById("account-name");
    if (shown) shown.textContent = "Logged in as (test account)";
  });
  for (const frame of page.frames()) await coverNames(frame).catch(() => {});
  await page.screenshot({ path: join(out, `${name}.png`) });
}

async function coverNames(frame: Frame): Promise<void> {
  await frame.evaluate((names) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      const covered = names.reduce((t, n) => t.replaceAll(n, "(test account)"), text);
      if (covered !== text) node.textContent = covered;
    }
  }, names);
}

const online = (page: Page) =>
  page.evaluate(() => (window as unknown as { spectate?: { phase?: string } }).spectate ?? {});

// A wait of the tour (its steps may be slow while something moves in the page or the game's frame).
const moving = <T>(page: Page, work: Promise<T>, limitS: number): Promise<T> =>
  whilePageMoves(page, work, limitS * 1000, {
    servers: [values.relay as string],
    tell: (line) => note("moving", { line }),
  });

const untilPhase = (page: Page, phases: string[], limitS: number): Promise<string> =>
  moving(page, phaseReached(page, phases, limitS), limitS + 5);

async function phaseReached(page: Page, phases: string[], limitS: number): Promise<string> {
  const started = Date.now();
  let last = "";
  while ((Date.now() - started) / 1000 < limitS) {
    const state = await online(page);
    const text = await page
      .locator("#joining")
      .textContent()
      .catch(() => "");
    if (`${state.phase}|${text}` !== last) note("online", { state, steps: text });
    last = `${state.phase}|${text}`;
    if (phases.includes(state.phase ?? "")) return state.phase as string;
    await seconds(1);
  }
  throw new Error(`the online page did not reach ${phases.join(" or ")} in ${limitS} s`);
}

function gameFrame(page: Page): Frame {
  const frame = page.frame({ url: /net=parent/ });
  if (!frame) throw new Error("no game frame");
  return frame;
}

// The game frame once it has started to load (the online page says "framed" a moment before).
async function untilGameFrame(page: Page, limitS = 30): Promise<Frame> {
  for (const end = Date.now() + limitS * 1000; Date.now() < end; await seconds(0.5)) {
    const frame = page.frame({ url: /net=parent/ });
    if (frame) return frame;
  }
  return gameFrame(page);
}

async function logIn(page: Page): Promise<void> {
  await screenSize(page);
  await page.goto(tourUrl());
  await page.evaluate((relay) => {
    localStorage.setItem("bar-online.relay", relay);
    localStorage.setItem("bar-online.via", "relay");
    localStorage.removeItem("bar-online.login");
  }, values.relay as string);
  await page.reload();
  await page.locator("#login-name").waitFor({ timeout: 30_000 });
  await shot(page, "login");
  await page.fill("#login-name", user);
  await page.fill("#login-password", password);
  await page.locator("#login-remember").setChecked(false);
  await page.click("#login-submit");
  await page.waitForFunction(() => "onlineLobby" in window, null, { timeout: 60_000 });
  await page.waitForFunction(
    () =>
      (window as unknown as { spectate?: { battles?: number } }).spectate?.battles !== undefined,
  );
  note("logged-in", {
    kept: await page.evaluate(() => localStorage.getItem("bar-online.login") !== null),
  });
  await seconds(2);
  await shot(page, "list");
}

// The page reloaded at the list: what it shows at once and until it is logged in again.
async function reloadAtList(page: Page): Promise<void> {
  const reloadedAt = Date.now();
  const since = () => (Date.now() - reloadedAt) / 1000;
  await page.reload();
  const shown = () =>
    page.evaluate(() => ({
      form: !(document.getElementById("login") as HTMLElement).hidden,
      problem: document.getElementById("login-problem")?.textContent ?? "",
      account: !(document.getElementById("account") as HTMLElement).hidden,
      lobby: "onlineLobby" in window,
    }));
  for (let shots = 0; since() < 60; await seconds(0.25)) {
    const state = await shown().catch(() => null);
    note("reload-list", { s: since(), ...state });
    if (shots < 2 && state?.form) await shot(page, `reload-list-${shots++}`);
    if (state?.lobby) break;
  }
  await page.waitForFunction(() => "onlineLobby" in window, null, { timeout: 5_000 });
  note("reload-list-logged-in", { s: since() });
  await seconds(2);
  await shot(page, "reload-list-back");
}

// Watch… on the first running battle we may watch; its room (pictured), Watch the game; the viewer in the frame; Leave.
async function watch(page: Page): Promise<void> {
  if (values["min-age"]) await untilBattleAged(page, Number(values["min-age"]));
  else if (values.order) await page.locator("#order").selectOption(values.order);
  const rows = values.engine
    ? page.locator(`#battles .battle[data-engine="${values.engine}"]`)
    : page.locator("#battles .battle");
  const button = rows.locator("button").first();
  note("watch", {
    battle: await rows.locator(".title").first().textContent(),
    engine: values.engine,
  });
  await button.click();
  // the running game's room first: its players and chat, then Watch the game
  await untilPhase(page, ["room", "failed"], 900);
  if ((await online(page)).phase === "failed") throw new Error("the room's join failed");
  await seconds(2);
  await shot(page, "watch-room");
  await page.locator("#room-chat").getByRole("button", { name: "Watch the game" }).click();
  await untilPhase(page, ["framed", "failed"], 900);
  if ((await online(page)).phase === "failed") throw new Error("the watch failed");
  await followFrame(page, "watch", Number(values["watch-seconds"]));
  if (values["spectator-say"]) await sayToSpectators(page, values["spectator-say"]);
  if (fingers) await openPhoneChat(page, fingers);
  if (values.reload) {
    await reloadAndBack(page, "watch");
    await followFrame(page, "watch-after", Number(values["watch-seconds"]));
  }
  await gameFrame(page).locator("#leave-battle").click();
  await untilPhase(page, ["list", "room"], 60); // the battle's room while it runs, else the list
  await shot(page, "watch-left");
}

// The list ordered by age, until its first battle has run `minutes` (one the page saw start).
async function untilBattleAged(page: Page, minutes: number): Promise<void> {
  await page.locator("#order").selectOption("age");
  const first = page.locator("#battles .battle .time").first();
  const deadline = Date.now() + (minutes + 30) * 60_000;
  for (;;) {
    const age = listSeconds((await first.textContent({ timeout: 5000 }).catch(() => "")) ?? "");
    if (age >= minutes * 60) return note("aged", { seconds: age });
    if (Date.now() > deadline) throw new Error(`no battle seen running ${minutes} min`);
    await seconds(30);
    await page.locator("#order").selectOption("age"); // the list may have been redrawn
  }
}

// Our own room, created and joined as its owner (a public one with --public).
async function createRoom(page: Page): Promise<void> {
  await page.locator(values.public ? "#create-public-room" : "#create-room").click();
  await seconds(1.5);
  await shot(page, "create-steps");
  await untilPhase(page, ["room", "failed"], 300);
  if ((await online(page)).phase === "failed") throw new Error("the room could not be created");
}

// SimpleAI (the + AI menu's Beginner) added to team `ally` of our room; seen in it.
async function addAi(page: Page, ally: number): Promise<void> {
  await page.locator(`#room-chat .team[data-ally="${ally}"] button.add-ai`).click();
  await page.getByRole("menuitem", { name: "Beginner", exact: true }).click();
  await aiIn(page, ally).first().waitFor({ timeout: 30_000 });
}

// The ⋮ menu's `item` on the first AI of team `ally`.
async function aiMenu(page: Page, ally: number, item: string): Promise<void> {
  await aiIn(page, ally).first().locator(".row-menu").click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

// The first AI of team `ally` made the opponent `label` (its ⋮ menu's Difficulty).
async function aiDifficulty(page: Page, ally: number, label: string): Promise<void> {
  await aiIn(page, ally).first().locator(".row-menu").click();
  await page.getByRole("menuitemradio", { name: label, exact: true }).click();
}

// Our place picked in the You card: a team's ally number, or "watch".
const place = (page: Page, value: string) =>
  page.locator('#room-chat .room-you select[aria-label="Your team"]').selectOption(value);

const aiIn = (page: Page, ally: number) =>
  page.locator(`#room-chat .team[data-ally="${ally}"] li.ai`);

// The skirmish page's way out mid-game, as BAR's Quit: back to our room.
async function quitGame(page: Page): Promise<void> {
  // Leaving closes the frame, so the call is queued rather than awaited inside it.
  await gameFrame(page).evaluate(() => {
    const ui = (window as unknown as { ui?: { leave?: () => unknown } }).ui;
    setTimeout(() => ui?.leave?.(), 0);
  });
  await untilPhase(page, ["room"], 90);
}

// A game in our room against SimpleAI: created, the AI added, Start, the skirmish page in the
// frame, Ready at the start (the game chooses the commander's spot), the game, its way out.
async function play(page: Page): Promise<void> {
  await createRoom(page);
  await addAi(page, 1);
  await shot(page, "play-room");
  await footButton(page, "Start").click();
  await untilPhase(page, ["framed", "failed"], 600);
  if ((await online(page)).phase === "failed") throw new Error("the game could not start");
  if (values.place) await placeAtStart(page);
  else await untilGameRuns(page); // Ready at the start, as a player would
  if (values.reload) {
    await followFrame(page, "play", Number(values["reload-after"]));
    note("order-before", await checkOrder(page));
    await reloadAndBack(page, "play");
    note("order-after", await checkOrder(page));
  }
  await followFrame(page, "play", Number(values["play-seconds"]));
  await quitGame(page);
  await shot(page, "play-left");
}

// Our own room: created, `say` said in its chat and seen echoed; SimpleAI added, Start; `say`
// typed into BAR's chat in the game and seen in its panel; its way out.
async function room(page: Page, say: string): Promise<void> {
  await createRoom(page);
  if (values.checklist) return checklist(page);
  await sayInRoom(page, say);
  await addAi(page, 1);
  await footButton(page, "Start").click();
  await untilPhase(page, ["framed", "failed"], 300);
  if ((await online(page)).phase === "failed") throw new Error("the game could not start");
  await shot(page, "room-started");
  await sayInGame(page, say);
  await followFrame(page, "room", Number(values["play-seconds"]));
  await quitGame(page);
  await shot(page, "room-left");
}

// The lobby's lines about a room, as the page receives them (recorded in the page by
// recordLobbyLines): what the checklist reads beside the view.
const ROOM_COMMANDS = [
  "ADDSTARTRECT",
  "REMOVESTARTRECT",
  "SETSCRIPTTAGS",
  "REMOVESCRIPTTAGS",
  "CLIENTBATTLESTATUS",
  "REQUESTBATTLESTATUS",
  "JOINEDBATTLE",
  "LEFTBATTLE",
  "ADDBOT",
  "UPDATEBOT",
  "REMOVEBOT",
  "UPDATEBATTLEINFO",
  "SAIDBATTLEEX",
  "SAIDBATTLE",
];

// Keeps the lobby's incoming lines of ROOM_COMMANDS in window.lobbyLines (nothing sent is kept,
// nor a script password).
function recordLobbyLines(commands: string[]): void {
  const lines: string[] = [];
  (window as unknown as { lobbyLines: string[] }).lobbyLines = lines;
  const decoder = new TextDecoder();
  const Native = window.WebSocket;
  class Recorded extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      if (!String(url).includes("/lobby")) return;
      this.addEventListener("message", (event) => {
        const data = event.data;
        const text = typeof data === "string" ? data : decoder.decode(data, { stream: true });
        for (const line of text.split("\n")) {
          const words = line.split(" ");
          if (!commands.includes(words[0] ?? "")) continue;
          // JOINEDBATTLE battle user [script password]: the password is left out.
          lines.push(words[0] === "JOINEDBATTLE" ? words.slice(0, 3).join(" ") : line);
        }
      });
    }
  }
  window.WebSocket = Recorded;
}

// The recorded lines into lobby-lines.txt, scrubbed (before logging out: that reloads the page).
async function saveLobbyLines(page: Page): Promise<void> {
  const lines = await page
    .evaluate(() => (window as unknown as { lobbyLines?: string[] }).lobbyLines ?? [])
    .catch(() => []);
  writeFileSync(join(out, "lobby-lines.txt"), `${scrub(lines.join("\n"))}\n`);
}

// What the room view shows: the bar, the vote, the boxes, the teams' text.
const roomView = (page: Page) =>
  page.evaluate(() => {
    const text = (selector: string) =>
      [...document.querySelectorAll(selector)].map((e) => (e.textContent ?? "").trim());
    const picture = document.querySelector<HTMLCanvasElement>("#room-chat .room-map canvas");
    return {
      bar: text("#room-chat .room-bar button"),
      sub: text("#room-chat .room-sub"),
      shared: text("#room-chat .room-share").length > 0, // not its text: the room's password
      note: text("#room-chat .start-note"),
      problem: text("#room-chat .room-problem:not([hidden])"),
      vote: text("#room-chat .room-vote:not([hidden])"),
      boxes: [...document.querySelectorAll<HTMLElement>("#room-chat .boxes .box")].map((b) => ({
        team: b.textContent,
        left: b.style.left,
        top: b.style.top,
        width: b.style.width,
        height: b.style.height,
      })),
      picture: picture ? !picture.hidden && picture.width : null,
      teams: text("#room-chat .room-teams .team"),
      place:
        document.querySelector<HTMLSelectElement>(
          '#room-chat .room-you select[aria-label="Your team"]',
        )?.value ?? null,
    };
  });

type RoomView = Awaited<ReturnType<typeof roomView>>;

// Notes the view (and pictures it as `name`) once `done` holds of it, or after `limitS`.
async function step(
  page: Page,
  name: string,
  done: (view: RoomView) => boolean,
  limitS = 15,
): Promise<RoomView> {
  const started = Date.now();
  let view = await roomView(page);
  while (!done(view) && (Date.now() - started) / 1000 < limitS) {
    await seconds(0.5);
    view = await roomView(page);
  }
  note(`check-${name}`, { held: done(view), s: (Date.now() - started) / 1000, view });
  await shot(page, `check-${name}`);
  return view;
}

const barButton = (page: Page, name: string) =>
  page.locator("#room-chat .room-bar").getByRole("button", { name, exact: true });

const footButton = (page: Page, name: string) =>
  page.locator("#room-chat .room-foot").getByRole("button", { name, exact: true });

// My row's text in the view (our name is the account's, covered in pictures and notes).
const myRow = (page: Page) =>
  page
    .locator("#room-chat .room-teams li.me")
    .first()
    .textContent()
    .catch(() => "");

const inTeam = async (page: Page, ally: number) =>
  (await page.locator(`#room-chat .team[data-ally="${ally}"] li.me`).count()) > 0;

// The owner's checklist in our own room (see the top), then the game and its way out.
async function checklist(page: Page): Promise<void> {
  await step(page, "created", (v) => v.boxes.length > 0 && v.picture !== false, 20);
  note("check-owner", { shared: (await roomView(page)).shared });
  await addAi(page, 1);
  await step(page, "ai-added", (v) => v.note.some((n) => n.startsWith("Loads the game")));
  await moveAi(page, 2);
  await step(page, "ai-moved", () => true);
  await aiDifficulty(page, 2, "Hard");
  await step(
    page,
    "ai-hard",
    (v) => v.teams.some((t) => /BARb\d/.test(t) && t.includes("Hard AI")),
    30,
  );
  await aiMenu(page, 2, "Remove");
  await step(page, "ai-removed", (v) => !v.teams.some(hasAi));
  await addAi(page, 1);
  await place(page, "watch");
  await step(page, "spectate", (v) => v.place === "watch");
  await place(page, "0");
  await step(page, "play", (v) => v.place === "0");
  note("check-me", { inTeam: await inTeam(page, 0), row: scrub((await myRow(page)) ?? "") });
  if (values.map) await changeMap(page, values.map);
  if (values["skip-play"]) return leaveRoom(page);
  await footButton(page, "Start").click();
  await voteOnStart(page);
  await untilPhase(page, ["framed", "failed"], 300);
  if ((await online(page)).phase === "failed") throw new Error("the game could not start");
  await untilGameRuns(page);
  await shot(page, "check-game");
  await followFrame(page, "check-game", Number(values["play-seconds"]));
  await quitGame(page);
  await shot(page, "check-left");
}

// Our room's AI moved to team `ally` with its row's menu; seen there.
async function moveAi(page: Page, ally: number): Promise<void> {
  await aiMenu(page, 1, `Move to Team ${ally + 1}`);
  await aiIn(page, ally).first().waitFor({ timeout: 30_000 });
}

// Our room's map changed to `map` (its name or label) in the map sheet; the room's title line names it.
async function changeMap(page: Page, map: string): Promise<void> {
  await page.locator("#room-chat .change-map").click();
  const byName = page.locator(`.map-sheet .map-option[data-map="${map}"]`);
  await byName
    .or(page.locator(".map-sheet .map-option", { hasText: map }))
    .first()
    .click();
  await step(page, "map", (v) => v.sub.some((s) => s.startsWith(map)), 30);
}

// A team's block holds an AI.
const hasAi = (team: string) => /(SimpleAI|BARb)\d/.test(team);

// The room's bar once its game runs: the page joins it.
const gameRuns = (view: RoomView) => view.bar.includes("Join game");

// Leaves the room before its game (the checklist with --skip-play).
async function leaveRoom(page: Page): Promise<void> {
  await barButton(page, "Leave").click();
  await untilPhase(page, ["list"], 60);
  await shot(page, "check-left");
}

// Start asked: the vote the autohost calls (if it calls one: alone in the room the game starts
// at once), our Yes, and its end.
async function voteOnStart(page: Page): Promise<void> {
  const view = await step(page, "start-vote", (v) => v.vote.length > 0 || gameRuns(v), 10);
  if (view.vote.length === 0) return;
  const yes = page.locator("#room-chat .room-vote").getByRole("button", { name: "Yes" });
  if (await yes.isEnabled().catch(() => false)) await yes.click();
  await step(page, "vote-yes", () => false, 2);
  await step(page, "vote-end", (v) => v.vote.length === 0, 60);
}

// `say` typed into the room's chat and sent; seen once the lobby echoes it.
async function sayInRoom(page: Page, say: string): Promise<void> {
  await seconds(3);
  await shot(page, "room");
  await page.fill("#room-chat input", say);
  await page.press("#room-chat input", "Enter");
  const echoed = page.locator("#room-chat .lines .mine .text", { hasText: say });
  await echoed.first().waitFor({ timeout: 30_000 });
  note("room-said", { lines: await page.locator("#room-chat .lines li").allTextContents() });
  await shot(page, "room-said");
}

// The engine's frame and sleep counters in the game frame, or null before the viewer is there.
function engineState(frame: Frame): Promise<EngineState | null> {
  return frame
    .evaluate(() => {
      const { ui } = globalThis as unknown as GameGlobals;
      const at = ui?.viewer?.units?.frame;
      return typeof at === "number" ? { frame: at, sleep: ui?.sleepCounts?.() ?? null } : null;
    })
    .catch(() => null);
}

// The graph's span over the playback bar against the bar's own: a battle watched live widens
// both as it goes on, so the graph's span must not stay as it was when the viewer mounted.
function graphSpan(frame: Frame): Promise<GraphSpan | null> {
  return frame
    .evaluate(() => {
      const { ui } = globalThis as unknown as GameGlobals;
      const stats = ui?.stats?.();
      if (!stats || !ui?.transport) return null;
      const { first, last } = stats.frames;
      const bins = Math.max(0, ...stats.unitsAlive.map((s) => s.length));
      return { first, last, bar: ui.transport.last, bins };
    })
    .catch(() => null);
}

interface GraphSpan {
  first: number;
  last: number; // the graph's last frame
  bar: number; // the playback bar's last frame
  bins: number; // the bins with a unit count so far
}

interface EngineState {
  frame: number;
  sleep: { skipped: number; slept: number } | null;
}

interface GameGlobals {
  ui?: {
    viewer?: { units?: { frame: number } };
    sleepCounts?: () => { skipped: number; slept: number } | null;
    stats?: () => { frames: { first: number; last: number }; unitsAlive: number[][] };
    transport?: { last: number };
    log?: string[];
    liveChat?: { from: string; to: string; text: string }[] | null;
  };
  skirmish?: { ui?: { typing(): boolean; labels(): { panel: string; text: string }[] } };
  panels?: { labels(): { panel: string; text: string }[] };
}

// Once the game runs: Enter, `say`, Enter typed into the frame; BAR's chat panel shows the line.
async function sayInGame(page: Page, say: string): Promise<void> {
  const frame = await untilGameRuns(page);
  await page.mouse.click(width * 0.5, height * 0.25); // the frame has the keys (an empty click)
  await page.keyboard.press("Enter");
  await frame.waitForFunction(() => (window as GameGlobals).skirmish?.ui?.typing(), null, {
    timeout: 10_000,
  });
  await shot(page, "game-typing-open");
  await page.keyboard.type(say, { delay: 60 });
  await shot(page, "game-typing");
  await page.keyboard.press("Enter");
  // The input closed (its own text gone), the line the game server echoes in the panel.
  await frame.waitForFunction(
    (text) =>
      !(window as GameGlobals).skirmish?.ui?.typing() &&
      (window as GameGlobals).skirmish?.ui
        ?.labels()
        .some((l) => l.panel === "gui_chat.lua" && l.text.includes(text)),
    say,
    { timeout: 30_000 },
  );
  note("game-said", {
    chat: await frame.evaluate(() =>
      (window as GameGlobals).skirmish?.ui
        ?.labels()
        .filter((l) => l.panel === "gui_chat.lua")
        .map((l) => l.text),
    ),
  });
  await shot(page, "game-said");
}

// A joined room's game waits for its players to place their start: Ready (the game chooses).
async function readyAtStart(frame: Frame): Promise<void> {
  const ready = frame.getByRole("button", { name: "Ready", exact: true });
  if (await ready.isVisible().catch(() => false)) {
    note("start-ready");
    await ready.click().catch(() => {});
  }
}

const GAME_START_S = 300;

const untilGameRuns = (page: Page): Promise<Frame> =>
  moving(page, gameRunning(page), GAME_START_S + 5);

async function gameRunning(page: Page): Promise<Frame> {
  const started = Date.now();
  while ((Date.now() - started) / 1000 < GAME_START_S) {
    const frame = page.frame({ url: /net=parent/ });
    if (!frame) {
      await seconds(1);
      continue;
    }
    const played = await frame
      .evaluate(() => (window as GameGlobals).ui?.viewer?.units?.frame ?? 0)
      .catch(() => 0);
    if (played > 90) return frame;
    await keepEngineLog(page, "start").catch(() => {}); // what an engine that fails leaves
    await readyAtStart(frame);
    await seconds(2);
  }
  throw new Error(`the game did not start in ${GAME_START_S} s`);
}

// The game page in the frame, noted every 5 s for `limit` seconds once it has started to load.
// The game page's status: its status line's notices, and in a battle watched live the bar's
// readout in full (its title: how far behind live).
async function statusOf(frame: Frame): Promise<string> {
  const line = await frame
    .locator("#status")
    .textContent({ timeout: 2000 })
    .catch(() => "");
  const readout = frame.locator("#bar.live .time");
  const live = await readout.count().catch(() => 0);
  const bar = live ? await readout.getAttribute("title").catch(() => null) : null;
  return [line, bar].filter(Boolean).join("\n");
}

async function followFrame(page: Page, name: string, limit: number): Promise<void> {
  await untilGameFrame(page);
  const started = Date.now();
  let shots = 0;
  while ((Date.now() - started) / 1000 < limit) {
    const frame = gameFrame(page);
    const status = await statusOf(frame);
    const lobby = await page.evaluate(() =>
      (
        window as unknown as { barOnline?: { lobby?: { state(): unknown } } }
      ).barOnline?.lobby?.state?.(),
    );
    note(`${name}-frame`, {
      status,
      engine: await engineState(frame),
      graph: await graphSpan(frame),
      lobby: lobby ?? null,
      chat: await chatShown(frame),
    });
    const seen = (Date.now() - started) / 1000;
    if (shots < 3 && seen > [10, limit / 2, limit - 8][shots]) {
      await page.mouse.move(width * 0.5, height * 0.6); // the playback bar and its graph come back
      await page.mouse.move(width * 0.5, height * 0.65);
      await seconds(0.5);
      await shot(page, `${name}-${shots}`);
      shots++;
    }
    await seconds(5);
  }
  await keepEngineLog(page, name);
}

// The engine's log of the game in the frame (the viewer's and skirmish page's ui.log), scrubbed,
// into engine-<name>.txt: what BAR's chat shows only the tail of (a Lua error's trace) is there.
async function keepEngineLog(page: Page, name: string): Promise<void> {
  const lines = await gameFrame(page)
    .evaluate(() => (window as GameGlobals).ui?.log ?? [])
    .catch(() => []);
  writeFileSync(join(out, `engine-${name}.txt`), `${lines.map(scrub).join("\n")}\n`);
}

// The chat the watched battle's viewer shows: the interface's chat view's live lines
// (ui.liveChat); BAR's chat panel's lines (globalThis.panels) on a build from before that.
const chatShown = (frame: Frame) =>
  frame
    .evaluate(() => {
      const game = window as GameGlobals;
      const live = game.ui?.liveChat;
      if (live) return live.map((l) => `${l.from} -> ${l.to}: ${l.text}`);
      return game.panels
        ?.labels()
        .filter((l) => l.panel === "gui_chat.lua")
        .map((l) => l.text);
    })
    .catch(() => undefined);

// The game's simulation frame in the game frame (0 before its first).
const frameNumber = (page: Page) =>
  page
    .frame({ url: /net=parent/ })
    ?.evaluate(() => (window as GameGlobals).ui?.viewer?.units?.frame ?? 0)
    .catch(() => 0) ?? Promise.resolve(0);

// The page reloaded in the game: it logs in by itself and offers the battle (it never goes back
// by itself); taking the offer goes back into the same battle (after the game server's reconnect
// time), and the engine catches up past the frame it had reached.
async function reloadAndBack(page: Page, name: string): Promise<void> {
  const before = await frameNumber(page);
  const battle = await page.evaluate(() => localStorage.getItem("bar-online.rejoin"));
  note(`${name}-reload`, { frame: before, kept: JSON.parse(battle ?? "null")?.kind ?? null });
  const reloadedAt = Date.now();
  const since = () => (Date.now() - reloadedAt) / 1000;
  await page.reload();
  const offer = page.locator("#rejoin-offer button").first();
  await offer.waitFor({ timeout: 120_000 });
  if ((await online(page)).phase !== "list") throw new Error("the page went somewhere by itself");
  await offer.click();
  await untilPhase(page, ["rejoining", "framed", "failed"], 120);
  note(`${name}-logged-in`, { s: since() });
  await shot(page, `${name}-rejoining`);
  await untilPhase(page, ["framed", "failed"], 600);
  if ((await online(page)).phase === "failed") throw new Error(`the ${name} rejoin failed`);
  note(`${name}-framed`, { s: since() });
  await untilGameFrame(page);
  for (let frame = 0; frame <= before; frame = await frameNumber(page)) {
    if (since() > 900)
      throw new Error(`the engine did not get past frame ${before} after the reload`);
    await readyAtStart(gameFrame(page)).catch(() => {});
    await seconds(2);
  }
  note(`${name}-past-before`, { s: since(), before });
  const status = () => statusOf(gameFrame(page));
  while (/catching up|behind live/i.test((await status()) ?? "")) {
    if (since() > 900) throw new Error(`the engine did not catch up after the reload`);
    await seconds(2);
  }
  note(`${name}-caught-up`, { s: since(), frame: await frameNumber(page), status: await status() });
  await shot(page, `${name}-back`);
}

// The place check in the game frame once it has the skirmish page's interface (ui.checkPlace):
// fails the tour when the start could not be placed by a click.
async function placeAtStart(page: Page): Promise<void> {
  await moving(page, placeCheckReady(page), GAME_START_S + 5);
  const place = await gameFrame(page)
    .evaluate(() => (window as PlaceGlobals).ui?.checkPlace?.())
    .catch((error: Error) => ({ ok: false, problems: [error.message] }));
  note("place", place);
  await shot(page, "play-placed");
  if (!place?.ok) throw new Error(`the start could not be placed: ${JSON.stringify(place)}`);
}

// Until the game page in the frame offers its place check.
async function placeCheckReady(page: Page): Promise<void> {
  const started = Date.now();
  const ready = () =>
    page
      .frame({ url: /net=parent/ })
      ?.evaluate(() => typeof (window as PlaceGlobals).ui?.checkPlace === "function")
      .catch(() => false);
  for (let tick = 0; !(await ready()); tick++) {
    if ((Date.now() - started) / 1000 > GAME_START_S)
      throw new Error(`no game page to place in, ${GAME_START_S} s`);
    await keepEngineLog(page, "start").catch(() => {});
    if (tick % 15 === 0) await notePlaceWait(page, tick);
    await seconds(1);
  }
}

// What the wait for the game page sees: the frames' addresses, the page's status line, a picture.
async function notePlaceWait(page: Page, tick: number): Promise<void> {
  const frame = page.frame({ url: /net=parent/ });
  note("place-wait", {
    frames: page.frames().map((f) => f.url().split("?")[0]),
    game: frame ? await statusOf(frame) : null,
  });
  await shot(page, `place-wait-${tick}`);
}

interface PlaceGlobals {
  ui?: { checkPlace?: () => Promise<{ ok: boolean; problems: string[] }> };
}

// The order check in the game frame (skirmish page: ui.checkOrder).
async function checkOrder(page: Page): Promise<object> {
  return gameFrame(page)
    .evaluate(
      () =>
        (
          window as unknown as { ui?: { checkOrder?: () => Promise<object> } }
        ).ui?.checkOrder?.() ?? {
          error: "no ui.checkOrder",
        },
    )
    .catch((error: Error) => ({ error: error.message }));
}

// The site's login, and its reach to a relay on this machine.
async function prepareBrowser(browser: Browser, origin: string, relay: string): Promise<void> {
  const login = extraHeaders(process.env.CHECK_SITE_HEADERS);
  if (login) await sendLogin(browser, origin, login);
  if (isLoopback(relay)) note("local-network", await allowLocalNetwork(browser, origin));
}

const lock = await acquireHostLock(hostBrowserLockPath());
const session = await connectHost(hostCdpUrl());
const page = session.page;
await page.addInitScript(recordLobbyLines, ROOM_COMMANDS);
await prepareBrowser(session.browser, new URL(values.url).origin, values.relay);
const lines: string[] = [];
page.on("console", (message) => lines.push(`${message.type()} ${scrub(message.text())}`));
page.on("pageerror", (error) => note("page-error", { error: error.message }));
let code = 0;
try {
  const headers = extraHeaders(process.env.CHECK_SITE_HEADERS) ?? undefined;
  note("site-build", { build: await tourBuild(values.url, { expected: values.build, headers }) });
  await logIn(page);
  if (values["reload-list"]) await reloadAtList(page);
  if (values.room) await room(page, values.say ?? "hello");
  else {
    if (!values["skip-watch"]) await watch(page);
    if (!values["skip-play"]) await play(page);
  }
  await saveLobbyLines(page);
  await page.click("#logout");
  await page.locator("#login-name").waitFor({ timeout: 30_000 });
  note("logged-out", {
    kept: await page.evaluate(() => localStorage.getItem("bar-online.login") !== null),
  });
} catch (error) {
  code = 1;
  note("failed", { error: error instanceof Error ? error.message : String(error) });
  await shot(page, "failed").catch(() => {});
  await saveLobbyLines(page);
  await page.click("#logout").catch(() => {});
} finally {
  writeFileSync(join(out, "console.txt"), `${lines.join("\n")}\n`);
  await session.close();
  lock.release();
}
process.exit(code);
