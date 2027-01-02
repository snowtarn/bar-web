// The interface's layout rules in a real browser on the demo page.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { withDemo } from "./ui-demo.ts";

test("a hidden players overview is not shown, handle and all", async () => {
  await withDemo(async (page) => {
    const display = () =>
      page.locator("#players").evaluate((view) => getComputedStyle(view).display);
    assert.notEqual(await display(), "none");
    await page.locator("#players").evaluate((view) => {
      (view as HTMLElement).hidden = true;
    });
    assert.equal(await display(), "none");
  });
});

test("the open players overview names its bars, the closed one shows only its handle", async () => {
  await withDemo(async (page) => {
    const legend = page.locator("#players .legend");
    assert.equal(await legend.innerText(), "Stored\nEnergy\nMetal\nIncome");
    await page.locator("#players .handle").evaluate((handle) => (handle as HTMLElement).click());
    assert.equal(await legend.isVisible(), false);
  });
});

const visibility = (page: Page, selector: string) =>
  page.locator(selector).evaluate((shown) => getComputedStyle(shown).visibility);

const menuOpen = (page: Page, open: boolean) =>
  page.locator("#bar-menu").evaluate((menu, open) => {
    (menu as HTMLElement).hidden = !open;
  }, open);

test("the release notice is out of the way while the settings menu is open", async () => {
  await withDemo(async (page) => {
    await page.evaluate(() => {
      const notice = document.body.appendChild(document.createElement("div"));
      notice.id = "release-notice";
      notice.textContent = "A new version";
    });
    await menuOpen(page, true);
    assert.equal(await visibility(page, "#release-notice"), "hidden");
    await menuOpen(page, false);
    assert.equal(await visibility(page, "#release-notice"), "visible");
  });
});

test("an error toast waits for the settings menu to close; other toasts stay", async () => {
  await withDemo(async (page) => {
    await page.evaluate(async () => {
      const { mountToasts } = await import("/pages/ui/toasts.mjs" as string);
      const toasts = mountToasts(document.body);
      toasts.show({ kind: "error", text: "It failed" });
      toasts.show({ kind: "info", text: "Copied" });
    });
    await menuOpen(page, true);
    assert.equal(await visibility(page, ".toast.error"), "hidden");
    assert.equal(await visibility(page, ".toast.info"), "visible");
    await menuOpen(page, false);
    assert.equal(await visibility(page, ".toast.error"), "visible");
  });
});

const caption = (page: Page, selector: string) =>
  page.locator(selector).evaluate((button) => getComputedStyle(button, "::after").content);

test("on a phone the bar's buttons say what they are, elsewhere they do not", async () => {
  await withDemo(async (page) => {
    assert.equal(await caption(page, "#bar .chat"), "none");
    await page.evaluate(() => {
      document.documentElement.dataset.layout = "phone";
    });
    assert.match(await caption(page, "#bar .chat"), /label|Chat/);
  });
});

// Expands a player's row (null: none) as a tap on it does, and waits for the bars to follow.
async function choose(page: Page, team: number | null): Promise<void> {
  await page.evaluate((team) => {
    // biome-ignore lint/suspicious/noExplicitAny: the demo page's handle
    (globalThis as any).demoUi.ctx.players.expanded = team;
  }, team);
  await page.locator("#resources .chosen").waitFor({ state: team === null ? "hidden" : "visible" });
}

const captionsTop = (page: Page) =>
  page.locator("#captions").evaluate((captions) => getComputedStyle(captions).top);

// Waits until the captions are no longer at `top`: they move a moment after the bars come, in a
// resize observer's callback.
const captionsMoved = (page: Page, top: string) =>
  page.waitForFunction((was) => {
    const captions = document.querySelector("#captions");
    return captions !== null && getComputedStyle(captions).top !== was;
  }, top);

// Waits until they are back at `top`.
const captionsBack = (page: Page, top: string) =>
  page.waitForFunction((was) => {
    const captions = document.querySelector("#captions");
    return captions !== null && getComputedStyle(captions).top === was;
  }, top);

// The line of the chosen player's bars: a press shows their details under it, or hides them.
const pressLine = (page: Page) =>
  page.locator("#resources .chosen").evaluate((line) => (line as HTMLElement).click());

test("the resource bars show the player chosen, and leave their room when they go", async () => {
  await withDemo(async (page) => {
    const bars = page.locator("#resources");
    assert.equal(await bars.locator(".chosen").isVisible(), false);
    const before = await captionsTop(page);
    await choose(page, 1);
    assert.equal(await bars.locator(".owner").textContent(), "Bob");
    await pressLine(page);
    await captionsMoved(page, before);
    await choose(page, null);
    await captionsBack(page, before);
  });
});

test("no list of players and no resource bars where BAR draws its own panels", async () => {
  await withDemo(async (page) => {
    const before = await captionsTop(page);
    await choose(page, 1);
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: the demo page's handle
      (globalThis as any).demoUi.ctx.players.shown = false; // as player-wiring.mjs leavePlayersToBar
    });
    await page.locator("#players").waitFor({ state: "hidden" });
    await page.locator("#resources").waitFor({ state: "hidden" });
    await captionsBack(page, before);
  });
});

// Turns the demo page into a phone's, upright or not, as a reload on one would.
async function onPhone(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => {
    document.documentElement.dataset.layout = "phone";
    // biome-ignore lint/suspicious/noExplicitAny: the demo page's handle
    (globalThis as any).demoUi.ctx.layout = "phone";
  });
}

const heightOf = async (page: Page, selector: string) =>
  (await page.locator(selector).boundingBox())?.height ?? 0;

test("on a phone the resource bars are one slim line, until their setting is switched off", async () => {
  await withDemo(async (page) => {
    await onPhone(page, 844, 390);
    await choose(page, 1);
    assert.ok((await heightOf(page, "#resources .chosen")) <= 24);
    assert.ok((await heightOf(page, "#resources .meters")) <= 36);
    await page
      .locator('[data-event-item="resource_bars"]')
      .evaluate((b) => (b as HTMLElement).click());
    await page.locator("#resources").waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => localStorage.getItem("bar-web.resources")), "0");
  });
});

test("a press on the resource bars shows their details, the next hides them", async () => {
  await withDemo(async (page) => {
    await choose(page, 1);
    const details = page.locator("#resources .details");
    assert.equal(await details.isVisible(), false);
    await pressLine(page);
    assert.match(await details.innerText(), /190 \/ 1200/);
    await pressLine(page);
    assert.equal(await details.isVisible(), false);
  });
});

test("the teams' incomes are compared from the start, with no player chosen too", async () => {
  await withDemo(async (page) => {
    const teams = page.locator("#resources .teams");
    await teams.waitFor({ state: "visible" });
    assert.equal(
      await teams.locator(".metal").getAttribute("aria-label"),
      "metal income: Team 1 43%, Team 2 57%",
    );
  });
});

test("a player's name on the resource bars is text, whatever it holds", async () => {
  await withDemo(async (page) => {
    const name = "<img src=x><b>Eve</b>";
    await page.evaluate((name) => {
      // biome-ignore lint/suspicious/noExplicitAny: the demo page's handle
      (globalThis as any).demoUi.ctx.world().players[1].name = name;
    }, name);
    await choose(page, 1);
    const owner = page.locator("#resources .owner");
    assert.equal(await owner.textContent(), name);
    assert.equal(await owner.locator("*").count(), 0);
  });
});
