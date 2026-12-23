// A room by link, played on a site in the host machine's Chrome: two windows, a host and
// a friend, no BAR account. The host opens the room page (a new room), the friend opens its link and
// joins by name, the host adds an AI (--ai, a difficulty: Beginner, Easy, ..., Expert) and starts; both games run in the online page's frame
// for --play-seconds, noted every 5 s (each engine's frame: the friend's behind the host's is the
// room's delay), with pictures of both windows. With --quit, the friend then quits the game and
// must be back in the room (its chat still reaches the host), then the host, whose room must
// offer Start again. With --public, the host lists its room and the friend finds it among the
// public rooms of a room page of its own and joins from there, not by the link.
//   node src/link-tour.ts --url https://site/room --out DIR [--ai Beginner] [--play-seconds 60]
//     [--quit] [--public] [--build ID]
// With --quick, both open the site's Open games page instead and press Quick match at the same
// moment: they must end in one game that starts by itself, and with --quit both are back on
// that page with the button.
//   node src/link-tour.ts --quick --url https://site/games --out DIR [--play-seconds 60] [--quit]
// status.jsonl starts with the site's build. With --build, the tour waits for the site to serve
// that build (its start, such as the commit) and fails if it does not (tour-build.ts).
// The site's Access login comes from CHECK_SITE_HEADERS, as for online-tour.ts.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Frame, Page } from "playwright-core";
import { connectHost, type Session } from "./browser.ts";
import { hostBrowserLockPath, hostCdpUrl } from "./config.ts";
import { acquireHostLock } from "./lock.ts";
import { sendLogin } from "./login-headers.ts";
import { extraHeaders } from "./origins.ts";
import { type Sight, sightProblem } from "./sight.ts";
import { tourBuild } from "./tour-build.ts";

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    out: { type: "string" },
    ai: { type: "string" },
    "play-seconds": { type: "string", default: "60" },
    quit: { type: "boolean", default: false },
    public: { type: "boolean", default: false },
    quick: { type: "boolean", default: false },
    build: { type: "string" },
  },
});
if (!values.url || !values.out) {
  console.error("usage: link-tour.ts --url ROOM_PAGE --out DIR [--ai NAME] [--play-seconds N]");
  process.exit(2);
}
const out = values.out;
mkdirSync(out, { recursive: true });

const seconds = (n: number) => new Promise((resolve) => setTimeout(resolve, n * 1000));
const note = (kind: string, data: object = {}) =>
  appendFileSync(
    join(out, "status.jsonl"),
    `${JSON.stringify({ t: new Date().toISOString(), kind, ...data })}\n`,
  );
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`) });

interface Side {
  name: string;
  session: Session;
  page: Page;
  lines: string[];
}

async function openSide(name: string): Promise<Side> {
  const session = await connectHost(hostCdpUrl());
  const login = extraHeaders(process.env.CHECK_SITE_HEADERS);
  if (login && session.browser)
    await sendLogin(session.browser, new URL(values.url as string).origin, login);
  const { page } = session;
  await page.setViewportSize({ width: 1280, height: 800 });
  const lines: string[] = [];
  page.on("console", (message) => lines.push(`${message.type()} ${message.text()}`));
  page.on("pageerror", (error) => note(`${name}-page-error`, { error: error.message }));
  return { name, session, page, lines };
}

// In the room at once (the room view, by a remembered or random name), then renamed `name`
// through the You card's name; the card names us so.
async function enterRoom(page: Page, name: string): Promise<void> {
  await page.locator("#room-chat .room-you .you-name").waitFor({ timeout: 30_000 });
  note("entered-as", { name: await page.locator(".room-you .you-name").textContent() });
  await page.click(".room-you .you-name-edit");
  await page.fill(".room-you .you-name-input", name);
  await page.click(".room-you .you-rename button[type=submit]");
  await page.locator(".room-you .you-name", { hasText: name }).waitFor({ timeout: 15_000 });
}

// The host's room, made by opening the room page: its link in the address bar at once, which
// the room view's Share shares.
async function createRoom(host: Side): Promise<string> {
  await host.page.goto(values.url as string);
  await host.page.locator(".room-card > header").waitFor({ timeout: 30_000 });
  const address = host.page.url();
  await shot(host.page, "host-name");
  await enterRoom(host.page, "Host");
  await host.page
    .locator(".room-card > header")
    .getByRole("button", { name: "Share" })
    .waitFor({ timeout: 5_000 });
  const link = host.page.url();
  if (link !== address) throw new Error(`the room's link ${link} is not its address ${address}`);
  note("created", { link });
  return link;
}

const teamsText = (page: Page) => page.locator("#room-chat .team").allTextContents();

// The host lets anyone join (Who can join); the friend's Open games page shows the room, whose
// Join is the host's link.
async function findPublicRoom(friend: Side, host: Side, link: string): Promise<void> {
  await host.page.locator(".room-card").getByRole("button", { name: "Anyone" }).click();
  await friend.page.goto(new URL("/games", values.url as string).href);
  const row = friend.page.locator("#public-rooms li", { hasText: "Host's room" });
  await row.waitFor({ timeout: 45_000 });
  const href = await row.locator("a.play-link").getAttribute("href");
  note("listed", { row: await row.innerText(), href });
  await shot(friend.page, "friend-public-rooms");
  if (new URL(href ?? "", friend.page.url()).href !== link)
    throw new Error(`the list's Join ${href} is not the room's link ${link}`);
  await row.locator("a.play-link").click();
}

async function joinRoom(friend: Side, host: Side, link: string): Promise<void> {
  if (values.public) await findPublicRoom(friend, host, link);
  else await friend.page.goto(link);
  await enterRoom(friend.page, "Amy");
  await host.page
    .locator("#room-chat .team li", { hasText: "Amy" })
    .first()
    .waitFor({ timeout: 30_000 });
  note("joined", { host: await teamsText(host.page), friend: await teamsText(friend.page) });
}

// `from` says `text` in the room's chat; `to` shows it, with `from`'s name (`hidden`: `to`'s room
// view is under its game, so the line is in it but not on screen).
async function say(from: Side, to: Side, text: string, hidden = false): Promise<void> {
  await from.page.fill(".room-card form.say input", text);
  await from.page.click(".room-card form.say button");
  const line = to.page.locator(".room-card .lines li", { hasText: text }).first();
  await line.waitFor({ timeout: 15_000, state: hidden ? "attached" : "visible" });
  const shown = (await line.textContent()) ?? "";
  note("chat", { from: from.name, to: to.name, sent: text, shown });
}

async function addAi(host: Side, ai: string): Promise<void> {
  // a map for 2 against 1 (the room's first, Hooked, takes 1 against 1 only)
  await host.page.locator("#room-chat .change-map").click();
  await host.page.locator(".map-sheet .map-option", { hasText: "Altair Crossing" }).click();
  const caption = host.page.locator("#room-chat .map-name", { hasText: "Altair" });
  await caption.waitFor({ timeout: 10_000 });
  note("map", { map: await caption.textContent() });
  // the friend's team (Team 2): a game of two sides, not a team with nobody in it
  const team = host.page.locator("#room-chat .team", { hasText: "Team 2" });
  await team.getByRole("button", { name: /Add an AI/ }).click();
  await team.getByRole("menuitem", { name: ai, exact: true }).click();
  await host.page.locator("#room-chat li.ai").first().waitFor({ timeout: 10_000 });
}

// The engine's simulation frame in the page's game frame (0 before it runs).
// the skirmish page: /play on a built site, player/skirmish/ in the repository
const gameFrame = (page: Page): Frame | null => page.frame({ url: /\/play\b|\/skirmish\// });
const engineFrame = async (page: Page) =>
  (await gameFrame(page)
    ?.evaluate(
      () =>
        (globalThis as { ui?: { viewer?: { units?: { frame?: number } } } }).ui?.viewer?.units
          ?.frame ?? 0,
    )
    .catch(() => 0)) ?? 0;
const sightOf = async (page: Page): Promise<Sight> =>
  (await gameFrame(page)
    ?.evaluate(() => {
      type Viewer = { viewAllyTeam: number; teams: { allyTeam: number }[] };
      const ui = (globalThis as { ui?: { team?: number; viewer?: Viewer } }).ui;
      if (!ui?.viewer || !Number.isInteger(ui.team)) return null;
      const team = ui.team as number;
      const allyTeam = ui.viewer.teams[team]?.allyTeam ?? -1;
      return { team, allyTeam, view: ui.viewer.viewAllyTeam };
    })
    .catch(() => null)) ?? null;

const statusText = async (page: Page) =>
  (await gameFrame(page)
    ?.locator("#status")
    .textContent({ timeout: 2000 })
    .catch(() => "")) ?? "";

// The engine's log in the page's game frame (the skirmish page's ui.log, or once an engine that
// never got to its game has stopped, the last lines in its result): its network lines, which
// the console does not carry.
type LogGlobals = { ui?: { log?: string[] }; result?: { log?: string[] } };
const engineLog = async (page: Page): Promise<string[]> =>
  (await gameFrame(page)
    ?.evaluate(() => {
      const globals = globalThis as LogGlobals;
      return globals.ui?.log ?? globals.result?.log ?? [];
    })
    .catch(() => [])) ?? [];

// Ready at the start, if the game asks (the game chooses the start spot).
async function readyAtStart(page: Page): Promise<void> {
  const ready = gameFrame(page)?.getByRole("button", { name: "Ready", exact: true });
  if (ready && (await ready.isVisible().catch(() => false))) await ready.click().catch(() => {});
}

async function untilBothRun(sides: Side[]): Promise<void> {
  const started = Date.now();
  while ((Date.now() - started) / 1000 < 300) {
    const frames = await Promise.all(sides.map((side) => engineFrame(side.page)));
    if (frames.every((frame) => frame > 90)) return note("both-run", { frames });
    for (const side of sides) await readyAtStart(side.page);
    await seconds(2);
  }
  throw new Error("the game did not run on both sides in 300 s");
}

// Each side sees its own ally team's view (a friend saw everything before).
async function checkSight(sides: Side[]): Promise<void> {
  const sights = await Promise.all(sides.map((side) => sightOf(side.page)));
  note("sight", { sights });
  const problems = sides.map((side, i) => sightProblem(side.name, sights[i] ?? null));
  const found = problems.filter((p) => p !== null);
  if (found.length > 0) throw new Error(found.join("; "));
}

// Both games followed for `limit` seconds: each engine's frame, its status, three pictures each.
async function follow(sides: Side[], limit: number): Promise<void> {
  const started = Date.now();
  let shots = 0;
  while ((Date.now() - started) / 1000 < limit) {
    const frames = await Promise.all(sides.map((side) => engineFrame(side.page)));
    const status = await Promise.all(sides.map((side) => statusText(side.page)));
    note("playing", { frames, behind: (frames[0] ?? 0) - (frames[1] ?? 0), status });
    if (shots < 3 && (Date.now() - started) / 1000 > [5, limit / 2, limit - 8][shots]) {
      for (const side of sides) await shot(side.page, `${side.name}-game-${shots}`);
      shots++;
    }
    await seconds(5);
  }
}

// The game quit as BAR's Quit does (the skirmish page's ui.quit()); its frame gone in 30 s.
async function quitToRoom(side: Side): Promise<void> {
  await gameFrame(side.page)?.evaluate(() => {
    (globalThis as { ui?: { quit?: () => void } }).ui?.quit?.();
  });
  await side.page.waitForSelector("#game-frame", { state: "detached", timeout: 30_000 });
  note(`${side.name}-back-in-room`);
  await shot(side.page, `${side.name}-after-quit`);
}

// After the game: the friend quits and still talks to the host in the room; the host quits and
// its room can start again.
async function quitBoth(host: Side, friend: Side): Promise<void> {
  await quitToRoom(friend);
  await say(friend, host, "back in the room", true); // the host still plays
  await quitToRoom(host);
  const start = host.page.locator(".room-card .actions").getByRole("button", { name: "Start" });
  await start.click({ trial: true, timeout: 15_000 }); // waits until it could be pressed
  note("room-can-start-again");
}

const quickCard = (page: Page) => page.locator("#quick-match");
const quickButton = (page: Page) => quickCard(page).getByRole("button", { name: "Find a game" });
const isHosting = (page: Page) => page.frame({ url: /[?&]room=host\b/ }) !== null;

// The page's game frame, once it has its address.
async function framedGame(page: Page): Promise<void> {
  await page.waitForSelector("#game-frame", { timeout: 20_000 });
  for (let i = 0; i < 40 && !gameFrame(page); i++) await seconds(0.25);
  if (!gameFrame(page)) throw new Error("the game frame has no game page");
}

// Both press Quick match at once; the page of each frames the game after the countdown, one as
// the host and one as the friend.
async function quickMatch(sides: Side[]): Promise<void> {
  for (const { page } of sides) {
    await page.goto(values.url as string);
    await quickButton(page).waitFor({ timeout: 30_000 }); // not there: the Worker has no quick match
  }
  await Promise.all(sides.map(({ page }) => quickButton(page).click()));
  note("pressed");
  for (const { page } of sides)
    await quickCard(page)
      .getByText(/^Against /)
      .waitFor({ timeout: 40_000 });
  await Promise.all(sides.map(({ page, name }) => shot(page, `${name}-quick-met`)));
  for (const { page } of sides) await framedGame(page);
  const hosts = sides.filter(({ page }) => isHosting(page)).map(({ name }) => name);
  if (hosts.length !== 1) throw new Error(`${hosts.length} of the two host the game, not one`);
  note("started", { host: hosts[0] });
}

// Both quit, the one who joined first, and each can press Quick match again.
async function quitQuick(sides: Side[]): Promise<void> {
  const joinedFirst = [...sides].sort((a, b) => +isHosting(a.page) - +isHosting(b.page));
  for (const side of joinedFirst) await quitToRoom(side);
  for (const { page } of sides) await quickButton(page).click({ trial: true, timeout: 15_000 });
  note("can-press-again");
}

// A room by its link: made, joined, talked in and started by its host.
async function roomByLink(host: Side, friend: Side): Promise<void> {
  const link = await createRoom(host);
  await joinRoom(friend, host, link);
  await say(host, friend, "hello from the host");
  await say(friend, host, "hi from the friend");
  await Promise.all([shot(host.page, "host-chat"), shot(friend.page, "friend-chat")]);
  if (values.ai) await addAi(host, values.ai);
  await shot(host.page, "host-room");
  await shot(friend.page, "friend-room");
  await host.page.locator(".room-card .actions").getByRole("button", { name: "Start" }).click();
  note("started");
}

const lock = await acquireHostLock(hostBrowserLockPath());
const sides: Side[] = [];
let code = 0;
try {
  const headers = extraHeaders(process.env.CHECK_SITE_HEADERS) ?? undefined;
  note("site-build", { build: await tourBuild(values.url, { expected: values.build, headers }) });
  sides.push(await openSide("host"));
  sides.push(await openSide("friend"));
  const [host, friend] = sides as [Side, Side];
  await (values.quick ? quickMatch(sides) : roomByLink(host, friend));
  await untilBothRun(sides);
  await follow(sides, Number(values["play-seconds"]));
  await checkSight(sides);
  if (values.quit) await (values.quick ? quitQuick(sides) : quitBoth(host, friend));
} catch (error) {
  code = 1;
  note("failed", { error: error instanceof Error ? error.message : String(error) });
  for (const side of sides) await shot(side.page, `${side.name}-failed`).catch(() => {});
} finally {
  for (const side of sides) {
    writeFileSync(join(out, `console-${side.name}.txt`), `${side.lines.join("\n")}\n`);
    writeFileSync(
      join(out, `engine-${side.name}.txt`),
      `${(await engineLog(side.page)).join("\n")}\n`,
    );
    await side.session.close().catch(() => {});
  }
  lock.release();
}
process.exit(code);
