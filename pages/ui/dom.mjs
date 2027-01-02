// Small DOM helpers shared by the interface's components.

export function element(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "dataset") Object.assign(e.dataset, value);
    else if (key in e) e[key] = value;
    else e.setAttribute(key, value);
  }
  e.append(...children);
  return e;
}

// Marks a control as the usage event `name` (usage/actions.mjs). A field `read` names the state
// it reads when used ({read: "on", as: "value"}).
export function tagEvent(e, name, fields = {}) {
  e.dataset.event = name;
  for (const [key, value] of Object.entries(fields))
    e.dataset[`event${key[0].toUpperCase()}${key.slice(1)}`] = String(value);
  return e;
}

// Marks a control whose usage event is sent from code, not by its attributes.
export function tagTracked(e, name) {
  e.dataset.tracked = name;
  return e;
}

// Written only when it changes: callers set flags every frame, and a write to <html> restyles
// the whole page.
export function setFlag(name, on) {
  const root = document.documentElement;
  const attribute = `data-${name}`;
  if (on === false || on === null || on === undefined) {
    if (root.hasAttribute(attribute)) root.removeAttribute(attribute);
    return;
  }
  const value = on === true ? "" : String(on);
  if (root.getAttribute(attribute) !== value) root.setAttribute(attribute, value);
}

// Writes text, titles and style only when they differ from what this writer last wrote. Any write
// restyles the page, which an every-frame update cannot afford on a slow phone. It assumes it is
// the only writer of what it writes.
export class DomWriter {
  #last = new WeakMap();

  /** True if it changed. */
  text(el, value) {
    if (!this.#changed(el, "textContent", value)) return false;
    el.textContent = value;
    return true;
  }

  /** True if it changed. */
  title(el, value) {
    if (!this.#changed(el, "title", value)) return false;
    el.title = value;
    return true;
  }

  /** True if it changed. */
  style(el, property, value) {
    if (!this.#changed(el, property, value)) return false;
    el.style[property] = value;
    return true;
  }

  #changed(el, key, value) {
    let last = this.#last.get(el);
    if (!last) {
      last = new Map();
      this.#last.set(el, last);
    }
    if (last.get(key) === value) return false;
    last.set(key, value);
    return true;
  }
}

export function hasFlag(name) {
  return document.documentElement.hasAttribute(`data-${name}`);
}
