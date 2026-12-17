// Collapsible views: a handle in the view's own corner collapses and opens it, and a collapsed
// view is only that handle in the same place. The state is a data-NAME-open flag on the root that
// interface.css goes by. The minimap does not close on a tap outside it: that tap would eat the first pan.

import { hasFlag, setFlag, tagEvent } from "../../ui/dom.mjs";

export function collapsible(name, handle, { title, open, onChange = () => {} }) {
  const flag = `${name}-open`;
  handle.dataset.panel = name;
  tagEvent(handle, "panel", { item: name, read: "expanded", as: "open" });
  const panel = {
    handle,
    get open() {
      return hasFlag(flag);
    },
    set(on) {
      setFlag(flag, on);
      handle.setAttribute("aria-expanded", String(on));
      handle.title = on ? `Hide ${title}` : `Show ${title}`;
      onChange(on);
    },
  };
  handle.addEventListener("click", () => panel.set(!panel.open));
  panel.set(open);
  return panel;
}

// Taps on it are inside the panel.
export function panelBody(e, name) {
  if (e) e.dataset.panelBody = name;
  return e;
}
