// The site's footer mounted without a browser, for tests.

import { mountSiteFoot } from "./site-foot.mjs";

// As much of an element as the footer needs.
class FakeElement {
  href = "";
  dataset = {};
  children = [];
  listeners = {};
  append(...children) {
    this.children.push(...children);
  }
  setAttribute() {}
  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }
  get text() {
    return this.children.map((child) => child.text ?? child).join(" ");
  }
}

export function mountedFoot(feedback = () => {}) {
  const page = new FakeElement();
  globalThis.document = { createElement: () => new FakeElement() };
  const foot = mountSiteFoot(page, { feedback });
  const [element] = page.children;
  return { foot, element, links: element.children.filter((child) => child.href) };
}
