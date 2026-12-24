import assert from "node:assert/strict";
import { test } from "node:test";
import { mountedFoot } from "../ui/fake-foot.mjs";
import { mountCredits } from "./credits.mjs";

function mounted({ hash = "", site = {} } = {}) {
  const added = [];
  const done = { addEventListener() {}, before: (link) => added.push(link) };
  const dialog = {
    open: false,
    addEventListener() {},
    showModal() {
      dialog.open = true;
    },
  };
  const elements = { credits: dialog, "credits-done": done };
  const { foot, element } = mountedFoot();
  mountCredits(foot, site, { doc: { getElementById: (id) => elements[id] }, hash });
  return { dialog, units: added[0], link: element.children.at(-1) };
}

test("the link in the foot opens the credits", () => {
  const { dialog, link } = mounted();
  assert.equal(link.text, "Credits");
  assert.equal(dialog.open, false);
  link.listeners.click({ preventDefault() {} });
  assert.equal(dialog.open, true);
});

test("an address that ends in #credits opens them at once", () => {
  assert.equal(mounted({ hash: "#credits" }).dialog.open, true);
});

test("the list by unit is beside the site's models", () => {
  const site = { finerModels: "https://data.example/finer-models/" };
  assert.equal(
    mounted({ site }).units.href,
    "https://data.example/finer-models/model-sets/credits.txt",
  );
});
