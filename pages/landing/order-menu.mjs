// The list order menu: an icon in the search bar opening radio items of filter.mjs SORTS.
// The icon is marked when the order is not the default.

import { element } from "../ui/dom.mjs";
import { icon } from "../ui/icons.mjs";
import { DEFAULT_SORT, SORTS } from "./filter.mjs";

export const orderTitle = (sort) => `Order: ${(SORTS[sort] ?? SORTS[DEFAULT_SORT]).label}`;

export function movedTo(at, key, count) {
  if (key === "ArrowDown") return (at + 1) % count;
  if (key === "ArrowUp") return (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

function itemOf(sort, label, hint) {
  const dataset = { sort, event: "order", eventOrder: sort };
  const text = [element("span", { className: "label" }, [label])];
  if (hint) text.push(element("span", { className: "hint" }, [hint]));
  return element("button", { type: "button", role: "menuitemradio", dataset, title: hint }, [
    element("span", { className: "tick", "aria-hidden": "true" }),
    element("span", { className: "text" }, text),
  ]);
}

// `set` marks the order shown without calling `chosen`. `offer` replaces the menu's orders.
export function mountOrderMenu(toggle, menu, chosen, sorts = SORTS) {
  toggle.prepend(icon("sort", 18));
  let items = [];
  let current = DEFAULT_SORT;

  const isOpen = () => !menu.hidden;
  const focusAt = (i) => items[i]?.focus();
  const chosenAt = () =>
    Math.max(
      0,
      items.findIndex((b) => b.dataset.sort === current),
    );
  const show = (open, { refocus = false } = {}) => {
    menu.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.classList.toggle("open", open);
    if (open) focusAt(chosenAt());
    else if (refocus) toggle.focus();
  };
  const set = (sort) => {
    current = sort in sorts ? sort : DEFAULT_SORT;
    for (const item of items)
      item.setAttribute("aria-checked", String(item.dataset.sort === current));
    toggle.title = orderTitle(current);
    toggle.querySelector(".sr").textContent = toggle.title;
    toggle.classList.toggle("active", current !== DEFAULT_SORT);
  };

  const offer = (offered) => {
    sorts = offered;
    items = Object.entries(sorts).map(([sort, { label, hint }]) => itemOf(sort, label, hint));
    menu.replaceChildren(...items);
    set(current);
  };

  toggle.addEventListener("click", () => show(!isOpen()));
  menu.addEventListener("click", (event) => {
    const sort = event.target.closest?.("[data-sort]")?.dataset.sort;
    if (!sort) return;
    show(false, { refocus: true });
    if (sort !== current) {
      set(sort);
      chosen(sort);
    }
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      event.stopPropagation(); // the page's Escape closes the filter panel otherwise
      show(false, { refocus: event.key === "Escape" });
      return;
    }
    const to = movedTo(items.indexOf(document.activeElement), event.key, items.length);
    if (to === null) return;
    event.preventDefault();
    focusAt(to);
  });
  document.addEventListener("pointerdown", (event) => {
    if (isOpen() && !menu.contains(event.target) && !toggle.contains(event.target)) show(false);
  });
  offer(sorts);
  show(false);
  return {
    set,
    offer,
    close: () => show(false),
    get open() {
      return isOpen();
    },
  };
}
