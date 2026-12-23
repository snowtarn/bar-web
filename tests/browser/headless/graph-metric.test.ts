// The graph's label on the demo page: it opens the list of metrics rather than changing the graph,
// and names the graph's top beside the value.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withDemo } from "./ui-demo.ts";

test("the graph's label opens the metrics, and one pressed is shown", async () => {
  await withDemo(async (page) => {
    const label = page.locator("#bar .metric");
    const press = (e: Element) => (e as HTMLElement).click();
    const list = page.locator("#bar .metric-list");
    await label.evaluate(press);
    assert.equal(await label.locator(".name").textContent(), "Damage taken");
    assert.equal(await list.locator(".on").textContent(), "Damage taken");
    await list.getByText("Units alive").evaluate(press);
    assert.equal(await list.isVisible(), false);
    await page.waitForFunction(
      () => document.querySelector("#bar .metric .name")?.textContent === "Units alive",
    );
    assert.match((await label.locator(".value").textContent()) ?? "", /of \d+$/);
  });
});
