// The tags on the landing page's cards: a filtered address (tag=) shows only replays with
// the tag, marked on every card, with the tag beside the count; the other filters have such chips too; a card's chip adds its tag to the filter
// (a replay then needs all the tags); the active chip and the tag beside the count take it
// away; the filter panel's ticks choose the same filter, counted on the icon, and "Clear
// filters" clears it.
import type { Page } from "playwright-core";
import { waitForResult } from "../src/run-page.ts";
import { listSettled, openFilters, openLanding } from "./checks.ts";

type Result = Record<string, unknown>;

const tagParam = (page: Page) => new URL(page.url()).searchParams.get("tag") ?? "";

// Follows the link `selector` (the first match) and waits for the landing page it leads to.
async function follow(page: Page, selector: string): Promise<void> {
  const before = page.url();
  await page.click(selector);
  await page.waitForURL((url) => url.href !== before);
  await waitForResult(page);
  await listSettled(page);
}

// Each card's tags, and whether the one filtered by is marked on it.
const cardTags = (page: Page) =>
  page.$$eval(".card", (cards) =>
    cards.map((c) => ({
      tags: [...c.querySelectorAll(".tag")].map((t) => t.textContent ?? ""),
      active: c.querySelector(".tag.active")?.textContent ?? "",
    })),
  );

export async function tagChecks(page: Page, landing: string, tag: string): Promise<Result> {
  await openLanding(page, `${landing}?tag=${tag}`);
  await listSettled(page);
  const cards = await cardTags(page);
  const filtered = {
    shown: cards.length,
    ok: cards.length > 0 && cards.every((c) => c.tags.includes(tag) && c.active === tag),
    count: await page.textContent("#count"),
    clearShown: await page.isVisible("#filter-chips a"),
  };
  await follow(page, ".card .tag.active");
  const chipCleared = { tag: tagParam(page), ok: tagParam(page) === "" };
  const first = (await cardTags(page))[0]?.tags[0] ?? "";
  await follow(page, ".card .tag");
  const chipChosen = { tag: tagParam(page), ok: first !== "" && tagParam(page) === first };
  await follow(page, "#filter-chips a");
  const clearCleared = { ok: tagParam(page) === "" && !(await page.isVisible("#filter-chips a")) };
  const several = await severalChecks(page, landing, tag);
  const choices = await choiceChipChecks(page, landing, tag);
  await openLanding(page, landing);
  await listSettled(page);
  const panel = await panelChecks(page, tag);
  return { filtered, chipCleared, chipChosen, clearCleared, several, choices, panel };
}

// A second tag added from a card's chip: both are in the address, every card shown has both,
// two chips are beside the count, and one of them takes only its own tag away.
async function severalChecks(page: Page, landing: string, tag: string): Promise<Result> {
  await openLanding(page, `${landing}?tag=${tag}`);
  await listSettled(page);
  await follow(page, ".card .tag:not(.active)");
  const tags = tagParam(page).split(",");
  const cards = await cardTags(page);
  const chips = await page.locator("#filter-chips a").count();
  await follow(page, "#filter-chips a");
  const left = tagParam(page);
  const ok =
    tags.length === 2 &&
    tags[0] === tag &&
    cards.length > 0 &&
    cards.every((c) => tags.every((t) => c.tags.includes(t))) &&
    chips === 2 &&
    left === tags[1];
  return { tags, shown: cards.length, chips, left, ok };
}

// Team size, length and age show as chips after the tags, and each takes only itself away.
async function choiceChipChecks(page: Page, landing: string, tag: string): Promise<Result> {
  await openLanding(page, `${landing}?tag=${tag}&size=1v1&len=short&since=30`);
  await listSettled(page);
  const chips = page.locator("#filter-chips a");
  const shown = await chips.allTextContents();
  await follow(page, '#filter-chips a:has-text("1v1")');
  const left = await chips.allTextContents();
  const params = new URL(page.url()).searchParams;
  const ok =
    shown.join() === `${tag},1v1,under 15 min,last 30 days` &&
    left.join() === `${tag},under 15 min,last 30 days` &&
    !params.has("size") &&
    params.get("len") === "short";
  return { shown, left, ok };
}

// The tag chosen in the filter panel, then cleared with "Clear filters".
async function panelChecks(page: Page, tag: string): Promise<Result> {
  await openFilters(page);
  await page.fill("#tags-input", tag);
  const offered = await page.$$eval("#tags-list [role=option]", (os) =>
    os.map((o) => o.textContent ?? ""),
  );
  await page.click(`#tags-list [role=option]:text-is("${tag}")`);
  await page.waitForTimeout(100);
  await listSettled(page);
  // The list closes on a pick: open, it would cover the buttons below.
  const listClosed = await page.isHidden("#tags-list");
  const cards = await cardTags(page);
  const chosen = {
    tag: tagParam(page),
    shown: cards.length,
    iconCount: await page.textContent("#filters-count"),
    clearShown: await page.isVisible("#filter-chips a"),
  };
  await page.click("#filters-reset");
  await page.waitForTimeout(100);
  await listSettled(page);
  const cleared = {
    tag: tagParam(page),
    ticked: await page.locator("#tags .combo-chips .tag").count(),
  };
  await page.click("#filters-done");
  const ok =
    listClosed &&
    offered.includes(tag) &&
    chosen.tag === tag &&
    cards.length > 0 &&
    cards.every((c) => c.tags.includes(tag) && c.active === tag) &&
    chosen.iconCount === "1" &&
    chosen.clearShown &&
    cleared.tag === "" &&
    cleared.ticked === 0;
  return { offered: offered.length, listClosed, chosen, cleared, ok };
}
