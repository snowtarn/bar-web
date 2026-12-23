import assert from "node:assert/strict";
import { test } from "node:test";
import { mountedFoot } from "./fake-foot.mjs";

test("Send feedback opens the page's form and leaves the address as it is", () => {
  const done = [];
  const { links } = mountedFoot(() => done.push("opened"));
  links[0].listeners.click({ preventDefault: () => done.push("kept") });
  assert.deepEqual(done, ["kept", "opened"]);
});

test("both links are counted", () => {
  const { links } = mountedFoot();
  assert.deepEqual(
    links.map((link) => link.dataset),
    [
      { event: "feedback", eventStep: "open", eventKind: "none" },
      { event: "link", eventItem: "contact" },
    ],
  );
});

test("a page's own link goes to the end", () => {
  const { foot, element } = mountedFoot();
  foot.add("Source");
  assert.equal(element.text, "Send feedback · hello@snowtarn.dev · Source");
});
