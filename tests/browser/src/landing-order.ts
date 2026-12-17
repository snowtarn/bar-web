// The landing page's order chosen as a visitor chooses it: the search bar's order icon, then
// an order in its menu. The list must show cards again in that order's address. For
// check-site.ts --scroll (the built and the hosted site).
import type { Page } from "playwright-core";

interface OrderReport {
  sort: string | null;
  cards: number;
  label: string | null;
}

/** Chooses `sort` from the order menu and reports what the page then shows. */
export async function chooseOrder(page: Page, sort: string): Promise<OrderReport> {
  await page.evaluate(() => scrollTo(0, 0));
  await page.click("#sort-toggle");
  await page.click(`#sort-menu [data-sort="${sort}"]`);
  await page.waitForFunction(
    () => document.getElementById("list")?.getAttribute("aria-busy") === "false",
  );
  return page.evaluate(() => ({
    sort: new URLSearchParams(location.search).get("sort"),
    cards: document.querySelectorAll(".card").length,
    label: document.getElementById("sort-toggle")?.getAttribute("title") ?? null,
  }));
}

/** What is wrong with an order chosen as `sort`, or null. */
export function orderProblem(r: OrderReport, sort: string): string | null {
  if (r.sort !== sort) return `the order menu did not choose ${sort} (the address has ${r.sort})`;
  if (r.cards === 0) return `no cards after choosing ${sort}`;
  return null;
}
