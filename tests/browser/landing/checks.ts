// Checks of the landing page in a browser: search, the filters behind the search
// bar's icon (its mark and clearing), a replay link in the search bar at phone and
// laptop sizes, the feedback link, the enhancement request, fetching ahead, one
// click to play, a share link opening at its time and camera; and the phone
// interface's layout check (phone/reach.ts) extended to the landing page, a page that
// scrolls: each control is scrolled into view, then sampled.
import { setTimeout as wait } from "node:timers/promises";
import type { CDPSession, Page } from "playwright-core";
import { type ControlSample, type Problem, verdict } from "../phone/reach.ts";
import { emulate, type Screen, PHONE as SIDEWAYS, SIZES } from "../phone/touch.ts";
import { waitForResult } from "../src/run-page.ts";

type Result = Record<string, unknown>;

// The landing checks' phone, at one device pixel per CSS pixel.
export const PHONE: Screen = { ...SIDEWAYS, scale: 1 };

export async function openLanding(page: Page, url: string): Promise<Result> {
  await page.goto(url);
  return (await waitForResult(page, 60_000)) as Result;
}

const shownIds = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll("#list .card")].map((c) => (c as HTMLElement).dataset.id ?? ""),
  );

// Waits until the list is not adding cards (its feed's aria-busy).
export const listSettled = (page: Page) =>
  page.waitForFunction(
    () => document.getElementById("list")?.getAttribute("aria-busy") === "false",
  );

const settledIds = async (page: Page): Promise<string[]> => {
  await wait(100);
  await listSettled(page);
  return shownIds(page);
};

async function setControl(page: Page, id: string, value: string): Promise<string[]> {
  if (id === "q") await page.fill("#q", value);
  else await page.selectOption(`#${id}`, value);
  return settledIds(page);
}

// An order chosen from the search bar's order icon and its menu.
async function chooseOrder(page: Page, sort: string): Promise<string[]> {
  await page.click("#sort-toggle");
  await page.click(`#sort-menu [data-sort="${sort}"]`);
  return settledIds(page);
}

// The order menu by the keyboard: opened on the icon, the next order chosen with the arrow,
// the menu closed and the focus back on the icon.
async function orderByKeyboard(page: Page): Promise<Result> {
  await page.focus("#sort-toggle");
  await page.keyboard.press("Enter");
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-sort"));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await settledIds(page);
  const after = await page.evaluate(() => ({
    sort: new URLSearchParams(location.search).get("sort"),
    closed: (document.getElementById("sort-menu") as HTMLElement).hidden,
    focus: document.activeElement?.id,
    label: document.getElementById("sort-toggle")?.title,
  }));
  const ok =
    focused === "latest" && after.sort === "best" && after.closed && after.focus === "sort-toggle";
  return { focused, ...after, ok };
}

const filtersOpen = (page: Page) =>
  page.evaluate(() => (document.getElementById("filters") as HTMLDialogElement).open);

// The filters' dialogue opened through the search bar's icon, if it is closed.
export async function openFilters(page: Page): Promise<void> {
  if (!(await filtersOpen(page))) await page.click("#filters-toggle");
}

// The dialogue closed with "Done" (the page behind it is inert while it is open).
async function closeFilters(page: Page): Promise<void> {
  if (await filtersOpen(page)) await page.click("#filters-done");
}

// The dialogue as a modal: the focus goes into it, Escape closes it and the focus goes back
// to the icon; the icon says it is open meanwhile.
async function dialogueChecks(page: Page): Promise<Result> {
  await page.click("#filters-toggle");
  const inside = await page.evaluate(() =>
    document.getElementById("filters")?.contains(document.activeElement),
  );
  const expanded = await page.getAttribute("#filters-toggle", "aria-expanded");
  await page.keyboard.press("Escape");
  await wait(50); // the dialogue's close event is queued
  const after = await page.evaluate(() => ({
    open: (document.getElementById("filters") as HTMLDialogElement).open,
    focus: document.activeElement?.id,
    expanded: document.getElementById("filters-toggle")?.getAttribute("aria-expanded"),
  }));
  const ok =
    inside === true &&
    expanded === "true" &&
    !after.open &&
    after.focus === "filters-toggle" &&
    after.expanded === "false";
  return { inside, expandedWhileOpen: expanded, ...after, ok };
}

// What the filter icon and the count line show.
const filterMark = (page: Page) =>
  page.evaluate(() => {
    const icon = document.getElementById("filters-toggle") as HTMLElement;
    const count = document.getElementById("filters-count") as HTMLElement;
    const clear = document.getElementById("filters-clear") as HTMLElement;
    return {
      active: icon.classList.contains("active"),
      count: count.hidden ? "" : count.textContent,
      clearShown: !clear.hidden,
    };
  });

// Search and the filters, each on its own; the address keeps them; the icon is marked
// while a filter is chosen (the order, from its own icon, is not one), and "Clear filters"
// puts them all back and keeps the order. Team sizes are exact numbers, not classes.
export async function filterChecks(
  page: Page,
  known: { duel: string; large: string; player: string },
) {
  const all = await shownIds(page);
  const closedAtStart = !(await filtersOpen(page));
  const dialogue = await dialogueChecks(page);
  const search = await setControl(page, "q", known.player.toUpperCase());
  const address = await page.evaluate(() => location.search);
  await setControl(page, "q", "");
  await openFilters(page);
  const short = await setControl(page, "len", "short");
  const long = await setControl(page, "len", "long");
  await setControl(page, "len", "");
  const duels = await setControl(page, "size", "1v1");
  await setControl(page, "size", "");
  const sizes = await page.$$eval("#size option", (os) =>
    os.map((o) => (o as HTMLOptionElement).value),
  );
  await closeFilters(page);
  const keyboard = await orderByKeyboard(page);
  const latest = await chooseOrder(page, "oldest");
  await openFilters(page);
  await setControl(page, "len", "long");
  await closeFilters(page);
  const marked = await filterMark(page);
  await page.click("#filters-clear");
  await wait(100);
  await listSettled(page);
  const cleared = { ...(await filterMark(page)), shown: await shownIds(page) };
  return {
    all,
    closedAtStart,
    dialogue,
    sizes: { sizes, ok: sizes.join() === ",1v1,2v2,3v3,4v4,5v5,6v6,7v7,8v8,ffa" },
    teamSize: { shown: duels, ok: duels.includes(known.duel) && !duels.includes(known.large) },
    orderByKeyboard: keyboard,
    search: {
      asked: known.player,
      shown: search,
      ok: search.length === 1 && search[0] === known.duel,
    },
    addressKeepsSearch: address.includes(`q=${encodeURIComponent(known.player.toUpperCase())}`),
    lengthShort: { shown: short, ok: short.includes(known.duel) && !short.includes(known.large) },
    lengthLong: { shown: long, ok: long.includes(known.large) && !long.includes(known.duel) },
    sortOldest: latest,
    marked: { ...marked, ok: marked.active && marked.count === "1" && marked.clearShown },
    cleared: {
      ...cleared,
      ok: !cleared.active && !cleared.clearShown && cleared.shown.join() === latest.join(),
    },
  };
}

// "+N" on a card: all of the side's names show on hover, on keyboard focus and after a tap,
// each ends, and nothing on the page moves.
export async function moreNamesChecks(page: Page, url: string): Promise<Result> {
  await openLanding(page, url);
  await listSettled(page);
  const more = page.locator(".card .more-names").first();
  if ((await more.count()) === 0) return { problem: "no card has a +N", ok: false };
  const names = page.locator(".card .more").first().locator(".names");
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const before = { page: await height(), card: await page.locator(".card").first().boundingBox() };
  const shown = () => names.isVisible();
  const hiddenAtStart = !(await shown());
  await more.scrollIntoViewIfNeeded();
  await more.hover();
  const onHover = await shown();
  const listed = await names.locator("a.player").count();
  const said = Number(/^(\d+) players/.exec((await more.getAttribute("aria-label")) ?? "")?.[1]);
  await page.mouse.move(0, 0);
  const afterHover = !(await shown());
  await more.focus();
  const onFocus = await shown();
  await page.keyboard.press("Escape");
  const dismissed = !(await shown());
  await more.evaluate((button) => (button as HTMLElement).click());
  const onTap = await shown();
  await page.mouse.click(0, 0);
  const afterTap = !(await shown());
  await page.mouse.move(0, 0);
  const after = { page: await height(), card: await page.locator(".card").first().boundingBox() };
  const noJump = before.page === after.page;
  const ok =
    hiddenAtStart &&
    onHover &&
    afterHover &&
    onFocus &&
    dismissed &&
    onTap &&
    afterTap &&
    noJump &&
    listed === said;
  return { hiddenAtStart, onHover, listed, said, onFocus, dismissed, onTap, afterTap, noJump, ok };
}

// The site's view counts, answered only once the cards are drawn, still show on them (in an order
// that does not wait for the counts).
export async function lateViewsCheck(page: Page, url: string, watched: string): Promise<Result> {
  const drawn = Promise.withResolvers<void>();
  await page.route("**/views", async (route) => {
    await drawn.promise;
    await route.fulfill({ json: { updated: "", counts: { [watched]: 7 } } });
  });
  await page.goto(url); // the page's result waits for the counts
  const card = page.locator(`#list .card[data-id="${watched}"]`);
  await card.waitFor();
  const before = await card.locator(".views").count();
  drawn.resolve();
  const says = await card
    .locator(".views")
    .textContent({ timeout: 5000 })
    .catch(() => null);
  await page.unroute("**/views");
  return { before, says, ok: before === 0 && says === "7 views" };
}

// A replay link in the search bar, one the index has and one it has not: answered
// below the bar, and the list is not filtered by it.
export async function linkBoxChecks(page: Page, known: string, unknown: string) {
  const before = await shownIds(page);
  const answer = async (text: string) => {
    await page.fill("#q", text);
    await page.evaluate(
      () => (globalThis as { landing?: { linkAnswered: unknown } }).landing?.linkAnswered,
    );
    await wait(100);
    await listSettled(page);
    return page.evaluate(() => {
      const box = document.getElementById("link-answer") as HTMLElement;
      return {
        text: box.textContent,
        links: [...box.querySelectorAll("a")].map((a) => ({ text: a.textContent, href: a.href })),
        buttons: [...box.querySelectorAll("button")].map((b) => b.textContent),
      };
    });
  };
  const inIndex = await answer(`https://bar-rts.com/replays/${known}`);
  const notInIndex = await answer(unknown);
  let requested = null;
  if (notInIndex.buttons.includes("Request enhancement")) {
    await page.click("#link-answer button");
    await wait(100);
    requested = await page.evaluate(() => ({
      stored: localStorage.getItem("bar-web.enhance-requests"),
      shownInList: !(document.getElementById("requests") as HTMLElement).hidden,
      answer: (document.getElementById("link-answer") as HTMLElement).textContent,
    }));
  }
  const listKept = (await shownIds(page)).join() === before.join();
  const notALink = await answer("not a link");
  await page.fill("#q", "");
  await wait(100);
  return { listKept, inIndex, notInIndex, requested, notALink };
}

// "Send feedback" at the bottom of the page opens the feedback form.
export async function feedbackLinkCheck(page: Page): Promise<Result> {
  const link = await page.evaluate(() => {
    const a = document.getElementById("feedback-link") as HTMLAnchorElement;
    const foot = a.closest("footer");
    return { text: a.textContent, inFoot: foot !== null, last: foot?.nextElementSibling?.tagName };
  });
  await page.click("#feedback-link");
  await wait(200);
  const opened = await page.isVisible("#feedback");
  const kinds = await page.locator("#feedback .kinds label").allTextContents();
  const chosen = await page.locator("#feedback .kinds input:checked").getAttribute("value");
  const foot = await page.locator("footer a").allTextContents();
  await page.keyboard.press("Escape");
  await wait(100);
  const closed = await page.isHidden("#feedback");
  const ok =
    link.inFoot &&
    opened &&
    closed &&
    kinds.join() === "Feature,Bug" &&
    chosen === "request" &&
    foot.join() === "Send feedback,hello@snowtarn.dev";
  return { ...link, opened, closed, kinds, chosen, foot, ok };
}

// What was fetched ahead of a click (the landing page's own count).
export async function aheadState(page: Page) {
  await page.waitForFunction(
    () => (globalThis as { landing?: { choice: unknown } }).landing?.choice,
  );
  return page.evaluate(async () => {
    const state = (
      globalThis as {
        landing?: { ready(): Promise<void>; ahead: { stats: unknown }; choice: string };
      }
    ).landing;
    await state?.ready();
    return { choice: state?.choice, stats: state?.ahead.stats };
  });
}

// Every control within `scope` (a selector), scrolled into view and sampled at five points.
function sampleLanding(scope: string): ControlSample[] {
  const out: ControlSample[] = [];
  const name = (e: Element) =>
    `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${e.className ? `.${String(e.className).split(" ").join(".")}` : ""} "${(e.textContent ?? "").trim().slice(0, 20)}"`;
  const controls = ["a[href]", "button", "input", "select", "summary"].map((c) => `${scope} ${c}`);
  for (const e of document.querySelectorAll(controls.join(", "))) {
    const style = getComputedStyle(e);
    if (e.closest("[hidden]") || style.display === "none" || style.visibility === "hidden")
      continue;
    e.scrollIntoView({ block: "center", inline: "nearest" });
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const inset = 3;
    const points: [number, number][] = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + inset, r.top + inset],
      [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset],
      [r.right - inset, r.bottom - inset],
    ];
    const hits = points.map(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === e || e.contains(hit) || hit.closest("label")?.contains(e)));
    });
    const checkbox = e instanceof HTMLInputElement && e.type === "checkbox";
    out.push({
      name: name(e),
      rect: { x: r.left, y: r.top, width: r.width, height: r.height },
      hits,
      coveredBy: null,
      scrolls: false,
      inWindow: r.left >= 0 && r.right <= innerWidth + 0.5,
      touchTarget: !checkbox, // a checkbox is reached through its label
      compact: e.matches(".players a, .more-names"), // a name in a line of names: the smaller minimum
    });
  }
  scrollTo(0, 0);
  return out;
}

// The layout check at every size: no control covered, off the window's width
// or under the touch size; no sideways scrolling. The page is sampled with the filters'
// dialogue closed, then the dialogue's own controls with it open (it covers the page).
export async function landingLayout(
  page: Page,
  cdp: CDPSession,
  shot: (name: string) => Promise<void>,
): Promise<Result[]> {
  const out: Result[] = [];
  for (const screen of SIZES) {
    await emulate(page, cdp, { ...screen, scale: 1 });
    await page.mouse.move(0, 0); // a "+N" under the pointer would open over the controls
    await closeFilters(page);
    await wait(300);
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 0.5,
    );
    const minimum = screen.touch ? 44 : 16;
    const pageProblems: Problem[] = verdict(await page.evaluate(sampleLanding, "body"), minimum);
    await openFilters(page);
    await wait(300);
    const dialogue = verdict(await page.evaluate(sampleLanding, "#filters"), minimum);
    const problems = [...pageProblems, ...dialogue];
    await shot(`landing-${screen.width}x${screen.height}`);
    out.push({
      screen,
      layout: await page.evaluate(() => document.documentElement.dataset.layout),
      sideways,
      problems,
    });
  }
  return out;
}

// One click (or tap) on the top card: the watch page opens and draws its first picture.
export async function oneClick(page: Page): Promise<Result> {
  const href = await page.evaluate(
    () => (document.querySelector(".card .play") as HTMLAnchorElement).href,
  );
  const clicked = Date.now();
  await page.click(".card .play");
  const handle = await page.waitForFunction(
    () => {
      const g = globalThis as { result?: { error?: string } };
      if (g.result?.error) return { error: g.result.error };
      const mark = performance.getEntriesByName("first-picture")[0];
      return mark ? { at: performance.timeOrigin + mark.startTime } : null;
    },
    null,
    { timeout: 180_000, polling: 16 },
  );
  const found = (await handle.jsonValue()) as { at?: number; error?: string };
  return {
    href,
    url: page.url(),
    clickToPictureMs: found.at ? Math.round(found.at - clicked) : null,
    error: found.error,
  };
}

// A share link with a time and a camera: the page starts there.
export async function shareLink(
  page: Page,
  watchUrl: string,
  t: string,
  cam: string,
): Promise<Result> {
  const url = new URL(watchUrl);
  url.searchParams.set("t", t);
  url.searchParams.set("cam", cam);
  await page.goto(url.href);
  await page.waitForFunction(() => (globalThis as { result?: unknown }).result, null, {
    timeout: 180_000,
  });
  await wait(1500);
  return page.evaluate(
    ({ t, cam }) => {
      const { player, viewer } = (
        globalThis as unknown as {
          ui: {
            player: { frame: number };
            viewer: { camera: { target: number[]; distance: number } };
          };
        }
      ).ui;
      const [m, s] = t.split(":").map(Number);
      const want = ((m ?? 0) * 60 + (s ?? 0)) * 30;
      const [x, z, d] = cam.split(",").map(Number);
      const c = viewer.camera;
      return {
        wantFrame: want,
        frame: player.frame,
        frameOk: player.frame >= want && player.frame < want + 30 * 10,
        camera: { x: c.target[0], z: c.target[2], distance: c.distance },
        cameraOk:
          Math.abs((c.target[0] ?? 0) - (x ?? 0)) < 2 &&
          Math.abs((c.target[2] ?? 0) - (z ?? 0)) < 2 &&
          Math.abs(c.distance - (d ?? 0)) < 2,
      };
    },
    { t, cam },
  );
}

// A recording that is not there: the page says so on a card, with the way to the list.
export async function failureMessage(page: Page, watchUrl: string): Promise<Result> {
  await page.goto(watchUrl);
  const handle = await page.waitForFunction(
    () => {
      const card = document.querySelector(".problem-card");
      if (!card) return null;
      return {
        title: card.querySelector("h2")?.textContent ?? "",
        actions: [...card.querySelectorAll(".actions a")].map((a) => a.textContent),
      };
    },
    null,
    { timeout: 60_000 },
  );
  const card = (await handle.jsonValue()) as { title: string; actions: string[] };
  return {
    ...card,
    saysWhat: /not here/.test(card.title),
    leadsHome: card.actions.includes("All replays"),
  };
}
