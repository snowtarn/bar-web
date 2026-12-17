// A small menu behind a button, such as a row's ⋮ or a team's + AI. It opens as a popover so a
// scrolling card does not clip it. A checked item is the current one and picking it changes nothing.

import { element } from "../../ui/dom.mjs";

export function closesMenu(event, wrapper) {
  if (event.type === "keydown") return event.key === "Escape";
  return !wrapper.contains(event.target);
}

const GAP = 2; // px between the button and the menu
const EDGE = 8; // px kept from the window's edges
const MAX_HEIGHT = 420;

// Below the button where it fits, else above, else on the side with more room, where it scrolls.
export function menuPlace(at, { width, height }, tall) {
  const below = height - at.bottom - GAP - EDGE;
  const above = at.top - GAP - EDGE;
  const right = Math.max(EDGE, width - at.right);
  const wanted = Math.min(MAX_HEIGHT, tall);
  if (wanted <= below || (wanted > above && below >= above))
    return { top: at.bottom + GAP, right, maxHeight: Math.min(MAX_HEIGHT, below) };
  const maxHeight = Math.min(MAX_HEIGHT, above);
  return { bottom: height - at.top + GAP, right, maxHeight };
}

function place(list, button) {
  const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
  const spot = menuPlace(button.getBoundingClientRect(), view, list.scrollHeight);
  list.style.top = spot.top === undefined ? "auto" : `${spot.top}px`;
  list.style.bottom = spot.bottom === undefined ? "auto" : `${spot.bottom}px`;
  list.style.right = `${spot.right}px`;
  list.style.maxHeight = `${spot.maxHeight}px`;
}

// Falls back to showing in place where the browser has no popovers.
function showList(list, on) {
  if (!list.showPopover) list.hidden = !on;
  else if (on) list.showPopover();
  else if (list.matches(":popover-open")) list.hidePopover();
}

function itemButton({ label, run, checked }, close) {
  const button = element("button", { type: "button", className: "menu-item", textContent: label });
  if (checked === undefined) button.setAttribute("role", "menuitem");
  else {
    button.setAttribute("role", "menuitemradio");
    button.setAttribute("aria-checked", String(checked));
  }
  button.onclick = () => {
    close();
    if (!checked) run();
  };
  return button;
}

// A heading "" is a divider before an ungrouped item that follows a group.
export function withHeadings(items) {
  return items.flatMap((item, i) => {
    const before = items[i - 1]?.group;
    if (item.group && item.group !== before) return [{ heading: item.group }, item];
    if (!item.group && before) return [{ heading: "" }, item];
    return [item];
  });
}

const heading = (text) =>
  text
    ? element("p", { className: "menu-heading", textContent: text })
    : element("hr", { className: "menu-divider" });

export function menuButton(text, items, { title = "", className = "" } = {}) {
  const button = element("button", {
    type: "button",
    className: `menu-button quiet ${className}`.trim(),
    textContent: text,
    title,
  });
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  if (title) button.setAttribute("aria-label", title);
  const list = element("div", { className: "menu-list" });
  list.setAttribute("role", "menu");
  if (list.showPopover) list.popover = "manual";
  else list.hidden = true;
  let open = false;
  const wrapper = element("span", { className: "menu" }, [button, list]);
  const outside = (event) => {
    if (closesMenu(event, wrapper)) close();
  };
  function close() {
    open = false;
    showList(list, false);
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("keydown", outside);
    document.removeEventListener("scroll", scrolled, true);
    window.removeEventListener("resize", close);
  }
  // a scroll outside the menu moves the button away from it
  const scrolled = (event) => {
    if (!list.contains(event.target)) close();
  };
  list.append(
    ...withHeadings(items).map((item) =>
      "heading" in item ? heading(item.heading) : itemButton(item, close),
    ),
  );
  button.onclick = () => {
    if (open) return close();
    open = true;
    showList(list, true);
    if (list.showPopover) place(list, button);
    button.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", outside);
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", close);
    list.querySelector("button")?.focus();
  };
  return wrapper;
}
