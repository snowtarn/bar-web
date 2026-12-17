import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedSiteConfig } from "../../shared/site-config.mjs";
import { HOME_LABEL, homeAddress, mountHomeButton } from "./home-link.mjs";

const HERE = "https://bar.example/pages/player/watch/index.html?rec=/r/&t=1:00";

test("the configuration's home is the landing page, on the page's own origin", () => {
  assert.equal(
    homeAddress({ home: "/pages/landing/" }, HERE),
    "https://bar.example/pages/landing/",
  );
});

test("a site that names no home has no link", () => {
  assert.equal(homeAddress({}, HERE), null);
  assert.equal(homeAddress({ home: "" }, HERE), null);
  assert.equal(homeAddress(null, HERE), null);
});

test("a home on another origin is not taken", () => {
  assert.equal(homeAddress({ home: "https://elsewhere.example/" }, HERE), null);
  assert.equal(homeAddress({ home: "//elsewhere.example/" }, HERE), null);
});

// A stand-in for the few DOM calls the button makes (dom.mjs element, icons.mjs icon).
class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.attributes = {};
    this.dataset = {};
    this.children = [];
    this.classList = { add() {} };
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
}
globalThis.document ??= {
  createElement: (tag) => new FakeElement(tag),
  createElementNS: (_, tag) => new FakeElement(tag),
};

// The bar's gear: records what is put before it.
const gear = () => ({
  placed: [],
  before(node) {
    this.placed.push(node);
  },
});
const site = (fields) => async () => ({ ok: true, json: async () => checkedSiteConfig(fields) });

test("the home button goes just before the gear, named for screen readers", async () => {
  const at = gear();
  const button = await mountHomeButton(at, {
    here: HERE,
    fetchFn: site({ home: "/pages/landing/" }),
  });
  assert.deepEqual(at.placed, [button]);
  assert.equal(button.tag, "a");
  assert.equal(button.attributes.href, "https://bar.example/pages/landing/");
  assert.equal(button.attributes["aria-label"], HOME_LABEL);
});

test("a site that names no home gets no button", async () => {
  const at = gear();
  assert.equal(await mountHomeButton(at, { here: HERE, fetchFn: site({}) }), null);
  assert.deepEqual(at.placed, []);
});
