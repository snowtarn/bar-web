import assert from "node:assert/strict";
import { test } from "node:test";
import { mountUsageSwitch, usageSwitch } from "./usage-switch.mjs";

// A minimal document: elements are event targets that keep their properties and children.
function fakeDocument() {
  const make = (tag) =>
    Object.assign(new EventTarget(), {
      tag,
      type: "",
      checked: false,
      className: "",
      dataset: {},
      children: [],
      append(...c) {
        this.children.push(...c);
      },
    });
  globalThis.document = { createElement: make };
}

const handle = (extra = {}) => ({
  config: {},
  enabled: true,
  ready: Promise.resolve(),
  async setEnabled(on) {
    this.enabled = on;
  },
  ...extra,
});

test("a site without statistics has no switch", () => {
  fakeDocument();
  assert.equal(usageSwitch(handle({ config: null })), null);
  assert.equal(usageSwitch(null), null);
});

test("the checkbox shows the state and switches statistics off", () => {
  fakeDocument();
  const usage = handle();
  const [box, label] = usageSwitch(usage).children;
  assert.equal(label, "Usage statistics");
  assert.equal(box.checked, true);
  assert.equal(box.dataset.usageSwitch, "");
  box.checked = false;
  box.dispatchEvent(new Event("change"));
  assert.equal(usage.enabled, false);
});

test("the switch is added to the panel once the configuration is known", async () => {
  fakeDocument();
  const panel = document.createElement("div");
  const line = await mountUsageSwitch(panel, handle());
  assert.deepEqual(panel.children, [line]);
});
