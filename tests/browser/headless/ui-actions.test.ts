// The interface's controls as usage events, in a real browser on the demo page's made-up
// replay: every control is an event by its attributes or is named in NOT_ACTIONS (with its
// reason), and using a control gives the event the catalogue defines for it. The events
// are taken from the real observer (usage/actions.mjs); nothing is sent anywhere.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { withDemo } from "./ui-demo.ts";

const CONTROLS = "button, a[href], select, input, textarea, [role=button]";

// A click on the control itself (the bar and the menus move and fade, which a real click waits for).
const press = (page: Page, selector: string) =>
  page.locator(selector).evaluate((e) => (e as HTMLElement).click());

const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { seen: unknown[] }).seen.splice(0));

async function notActionSelectors(): Promise<string[]> {
  const { NOT_ACTIONS } = await import("../../../pages/usage/not-actions.mjs");
  return NOT_ACTIONS.map((entry: { selector: string }) => entry.selector);
}

test("every control is a usage event or is named as not one", async () => {
  const exempt = (await notActionSelectors()).join(", ");
  await withDemo(async (page) => {
    const unmarked = await page.evaluate(
      ({ controls, exempt }) =>
        [...document.querySelectorAll<HTMLElement>(controls)]
          .filter((e) => !e.closest("[data-event]") && !e.matches(exempt))
          .map((e) =>
            `${e.tagName.toLowerCase()}.${e.className} ${e.title || e.textContent}`.trim(),
          ),
      { controls: CONTROLS, exempt },
    );
    assert.deepEqual(unmarked, [], "controls with no data-event and no exemption");
  });
});

test("every data-event and data-tracked names an event of the catalogue", async () => {
  await withDemo(async (page) => {
    const unknown = await page.evaluate(() => {
      const events = (window as unknown as { events: object }).events;
      const names = [...document.querySelectorAll<HTMLElement>("[data-event], [data-tracked]")].map(
        (e) => e.dataset.event ?? e.dataset.tracked,
      );
      return names.filter((name) => !name || !(name in events));
    });
    assert.deepEqual(unknown, []);
  });
});

test("using a control gives the event the catalogue defines", async () => {
  await withDemo(async (page) => {
    await press(page, ".gear");
    await press(page, "button[data-event-item=spoilers]");
    await press(page, "button[data-event-item=spoilers]");
    await press(page, ".chat");
    await press(page, "#chat .handle");
    await press(page, "#minimap-handle");
    assert.deepEqual(await seen(page), [
      { name: "panel", item: "menu", open: true },
      { name: "setting", item: "spoilers", value: "on" },
      { name: "setting", item: "spoilers", value: "off" },
      { name: "panel", item: "chat", open: true },
      { name: "panel", item: "chat", open: false },
      { name: "panel", item: "minimap", open: false },
    ]);
  });
});

test("a search in the chat says its length and never its text", async () => {
  await withDemo(async (page) => {
    await press(page, ".chat");
    await page.locator("#chat input[type=search]").evaluate((e) => {
      (e as HTMLInputElement).value = "Åke";
      e.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const events = (await seen(page)).filter((e) => (e as { name: string }).name === "chat");
    assert.deepEqual(events, [{ name: "chat", action: "search", length: 3 }]);
  });
});
