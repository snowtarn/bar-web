// Checks of the landing page's replay list in a browser: it streams (one page of the paged
// list at first, more as the visitor scrolls), every order of the order menu shows the
// replays the site's index has in that order, the place (order, cards, scroll) is found again
// after leaving for a replay and coming back, "More" works from the keyboard, and the list
// is a feed to a screen reader (role, positions, busy while it grows).
import type { Page } from "playwright-core";
import { SORTS } from "../../../pages/landing/filter.mjs";
import { compareShown } from "../../../pages/landing/list-stream.mjs";
import { listRequests, scrollThroughList } from "../src/list-scroll.ts";
import { waitForResult } from "../src/run-page.ts";
import { listSettled, openLanding } from "./checks.ts";
import { madeUpCounts } from "./site.ts";

type Result = Record<string, unknown>;
type Shot = (name: string) => Promise<void>;

interface Entry {
  id: string;
  enhanced: boolean;
}

const shownIds = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll(".card")].map((c) => (c as HTMLElement).dataset.id ?? ""),
  );

// The first screen reads one page; scrolling adds cards and fetches more pages.
async function streams(page: Page, landing: string, shot: Shot): Promise<Result> {
  const asked = listRequests(page);
  await openLanding(page, landing);
  await listSettled(page);
  const first = { cards: (await shownIds(page)).length, pages: asked.size };
  const scroll = await scrollThroughList(page, asked);
  await shot("list-scrolled");
  const ok = first.pages === 1 && scroll.pagesAfter >= 2 && scroll.cardsAfter > first.cards;
  return { first, scroll, ok };
}

// Each order of the menu: its first cards are the index's replays in that order.
async function orders(page: Page, landing: string, entries: Entry[]): Promise<Result> {
  const results: Record<string, boolean> = {};
  const counts = madeUpCounts(entries);
  for (const [name, sort] of Object.entries(SORTS)) {
    await openLanding(page, `${landing}?sort=${name}`);
    await listSettled(page);
    const shown = await shownIds(page);
    const expected = entries
      .filter((e) => e.enhanced)
      .sort(compareShown("watched" in sort ? { ...sort, counts } : sort))
      .slice(0, shown.length)
      .map((e) => e.id);
    results[name] = shown.length > 0 && shown.join() === expected.join();
  }
  return { ...results, ok: Object.values(results).every(Boolean) };
}

const place = (page: Page) =>
  page.evaluate(() => ({
    cards: document.querySelectorAll(".card").length,
    y: Math.round(scrollY),
    sort: document.querySelector<HTMLElement>('#sort-menu [aria-checked="true"]')?.dataset.sort,
  }));

// Scrolled down a long way in an order, left for a replay and back (and reloaded): the same
// order, as many cards, the same scroll.
async function comesBack(page: Page, landing: string): Promise<Result> {
  await openLanding(page, `${landing}?sort=short`);
  await scrollThroughList(page, new Set(), 3);
  await page.evaluate(() => scrollBy(0, -400));
  await page.waitForTimeout(400); // the place is saved once scrolling stops
  await listSettled(page);
  const left = await place(page);
  // a card's title on the screen, clicked where it is (no scrolling to it first)
  const clicked = await page.evaluate(() => {
    const onScreen = [...document.querySelectorAll<HTMLElement>(".card .title")].find((t) => {
      const r = t.getBoundingClientRect();
      return r.top >= 0 && r.top < innerHeight; // its top is on the screen
    });
    onScreen?.click();
    return Boolean(onScreen);
  });
  if (!clicked) return { left, ok: false, problem: "no card title on the screen" };
  await page.waitForURL(/watch/);
  await page.goBack();
  await waitForResult(page);
  await listSettled(page);
  const back = await place(page);
  await page.reload();
  await waitForResult(page);
  await listSettled(page);
  const reloaded = await place(page);
  const same = (p: typeof left) =>
    p.sort === left.sort && p.cards >= left.cards && Math.abs(p.y - left.y) <= 2;
  return { left, back, reloaded, ok: same(back) && same(reloaded) };
}

// "More" by the keyboard: focused and pressed, it adds cards.
async function moreByKeyboard(page: Page, landing: string): Promise<Result> {
  await openLanding(page, landing);
  await listSettled(page);
  const before = (await shownIds(page)).length;
  await page.focus("#more");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  await listSettled(page);
  const after = (await shownIds(page)).length;
  return { before, after, ok: after > before };
}

// The list as a screen reader meets it: a feed of numbered articles, not busy at rest, its
// count spoken when it changes.
async function feed(page: Page): Promise<Result> {
  const seen = await page.evaluate(() => {
    const list = document.getElementById("list") as HTMLElement;
    const cards = [...list.querySelectorAll("article")];
    return {
      role: list.getAttribute("role"),
      busy: list.getAttribute("aria-busy"),
      positions: cards.slice(0, 3).map((c) => c.getAttribute("aria-posinset")),
      size: cards[0]?.getAttribute("aria-setsize"),
      countLive: document.getElementById("count")?.getAttribute("aria-live"),
    };
  });
  const ok =
    seen.role === "feed" &&
    seen.busy === "false" &&
    seen.positions.join() === "1,2,3" &&
    seen.countLive === "polite";
  return { ...seen, ok };
}

// The counts of views: the most watched replay's card says so, and the order menu offers
// "Most watched" (it is the order the previous check ran through).
async function viewCounts(page: Page, landing: string): Promise<Result> {
  await openLanding(page, `${landing}?sort=watched`);
  await listSettled(page);
  const seen = await page.evaluate(() => ({
    first: document.querySelector(".card .views")?.textContent ?? "",
    order: document.querySelector<HTMLElement>('#sort-menu [data-sort="watched"]')?.textContent,
  }));
  return {
    ...seen,
    ok: /^\d+ views?$|^[\d.]+[kM] views$/.test(seen.first) && seen.order === "Most watched",
  };
}

/** The list's checks at the page's current size; pictures named with `prefix`. */
export async function listChecks(
  page: Page,
  landing: string,
  entries: Entry[],
  shot: Shot,
): Promise<Result> {
  const results: Result = {};
  results.streams = await streams(page, landing, shot);
  results.feed = await feed(page);
  results.orders = await orders(page, landing, entries);
  results.viewCounts = await viewCounts(page, landing);
  results.comesBack = await comesBack(page, landing);
  results.moreByKeyboard = await moreByKeyboard(page, landing);
  results.ok = Object.values(results).every((r) => (r as { ok?: boolean }).ok);
  return results;
}
