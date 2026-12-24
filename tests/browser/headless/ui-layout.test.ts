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
