// The landing page's replay list scrolled down as a visitor scrolls it: the list must grow
// and, where the view has more than one page of the paged list, fetch a second page
// (tools/replay/src/index/list.ts). For check-site.ts --scroll and the landing checks.
import type { Page } from "playwright-core";

// A page or search file of a paged list.
export const LIST_FILE = /\/replays\/pages\/[^/?]+\.json/;

export interface ScrollReport {
  cardsBefore: number;
  cardsAfter: number;
  pagesBefore: number;
  pagesAfter: number;
  /** The pages the view's streams may read (the landing page's own count). */
  pagesInView: number;
}

/** The list files `page` asks for from now on, each once. */
export function listRequests(page: Page): Set<string> {
  const asked = new Set<string>();
  page.on("request", (r) => {
    if (LIST_FILE.test(r.url())) asked.add(r.url());
  });
  return asked;
}

const cards = (page: Page) => page.locator(".card").count();

// Waits until the list is not loading (its feed's aria-busy).
const settled = (page: Page) =>
  page.waitForFunction(() => document.getElementById("list")?.getAttribute("aria-busy") !== "true");

function pagesInView(page: Page): Promise<number> {
  return page.evaluate(() => {
    type Stream = { files?: string[]; streams?: Stream[] };
    const view = (globalThis as { landing?: { view: { stream: Stream } } }).landing?.view;
    const count = (s: Stream): number =>
      s.streams ? s.streams.reduce((n, x) => n + count(x), 0) : (s.files?.length ?? 0);
    return view ? count(view.stream) : 0;
  });
}

/** Scrolls to the list's end `rounds` times, as far as the page adds cards by itself. */
export async function scrollThroughList(
  page: Page,
  asked: Set<string>,
  rounds = 6,
): Promise<ScrollReport> {
  await settled(page);
  const cardsBefore = await cards(page);
  const pagesBefore = asked.size;
  for (let i = 0; i < rounds; i++) {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(200);
    await settled(page);
  }
  return {
    cardsBefore,
    cardsAfter: await cards(page),
    pagesBefore,
    pagesAfter: asked.size,
    pagesInView: await pagesInView(page),
  };
}

/** What is wrong with a scroll, or null; a view of one page has nothing more to fetch. */
export function scrollProblem(r: ScrollReport): string | null {
  if (r.pagesInView < 2) return null;
  if (r.pagesAfter < 2)
    return `scrolling fetched no second page (${r.pagesAfter} of ${r.pagesInView})`;
  if (r.cardsAfter <= r.cardsBefore) return `scrolling added no cards (${r.cardsBefore})`;
  return null;
}
