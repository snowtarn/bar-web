// The filter panel's tag combobox with chips. Its drop-down stays closed until asked for, so
// opening the filters shows them all.

import { element } from "../ui/dom.mjs";
import { icon } from "../ui/icons.mjs";
import { tagLabel } from "./filter.mjs";

// The rest are found by typing.
const MAX_OFFERED = 40;

// A tag is found by its name and by its label. Those starting with `text` come first.
export function offeredTags(choices, picked, text, limit = MAX_OFFERED) {
  const needle = text.trim().toLowerCase();
  const names = (tag) => [tag, tagLabel(tag)];
  const holds = (tag) => names(tag).some((name) => name.includes(needle));
  const starts = (tag) => names(tag).some((name) => name.startsWith(needle));
  const rest = choices.filter((tag) => !picked.includes(tag) && holds(tag));
  return [...rest.filter(starts), ...rest.filter((tag) => !starts(tag))].slice(0, limit);
}

// In px, down to the holder's bottom: the dialog clips the list, which covers its buttons.
export function listHeight(top, bottom, least = 96, gap = 6) {
  return Math.max(least, bottom - top - gap);
}

// Wraps around. -1 means none lit yet.
export function moveLit(index, step, count) {
  if (count === 0) return -1;
  if (index < 0) return step > 0 ? 0 : count - 1;
  return (index + step + count) % count;
}

const tracked = (e) => {
  e.dataset.event = "filter";
  e.dataset.eventItem = "tag";
  return e;
};

// Not a tab stop: the field's keys do the same.
function toggleButton() {
  return element(
    "button",
    {
      type: "button",
      className: "combo-toggle",
      tabIndex: -1,
      title: "Show the tags",
      "aria-label": "Show the tags",
    },
    [icon("down", 14)],
  );
}

export function mountTagCombo(root, changed) {
  const input = root.querySelector("input");
  const chips = root.querySelector(".combo-chips");
  const list = root.querySelector("[role=listbox]");
  let choices = [];
  let picked = [];
  let lit = -1;

  const offers = () => offeredTags(choices, picked, input.value);
  const open = () => !list.hidden;

  function drawChips() {
    chips.replaceChildren(...picked.map(chip));
  }

  function chip(tag) {
    const button = tracked(
      element(
        "button",
        {
          type: "button",
          className: "tag active",
          title: "Stop filtering by this tag",
          "aria-label": `Tag ${tagLabel(tag)}: stop filtering by it`,
        },
        [tagLabel(tag), icon("close", 12)],
      ),
    );
    button.addEventListener("click", () => {
      pick(picked.filter((t) => t !== tag));
      input.focus();
    });
    return button;
  }

  function drawList() {
    const shown = offers();
    lit = Math.min(lit, shown.length - 1);
    list.replaceChildren(...shown.map((tag, i) => offer(tag, i === lit)));
    list.hidden = shown.length === 0;
    if (!list.hidden) fit();
    input.setAttribute("aria-expanded", String(!list.hidden));
    if (lit >= 0) {
      input.setAttribute("aria-activedescendant", `tag-offer-${lit}`);
      list.children[lit].scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function fit() {
    const holder = root.closest("dialog") ?? document.documentElement;
    const height = listHeight(
      list.getBoundingClientRect().top,
      holder.getBoundingClientRect().bottom,
    );
    list.style.maxHeight = `${height}px`;
  }

  function offer(tag, isLit) {
    const option = tracked(
      element(
        "div",
        { role: "option", id: `tag-offer-${offers().indexOf(tag)}`, className: "tag pick" },
        [tagLabel(tag)],
      ),
    );
    option.setAttribute("aria-selected", String(isLit));
    option.addEventListener("mousedown", (event) => event.preventDefault());
    // Closed after a pick: the list lies over the other filters and the dialog's buttons.
    option.addEventListener("click", () => {
      input.value = "";
      close();
      pick([...picked, tag]);
    });
    return option;
  }

  function pick(tags) {
    picked = tags;
    drawChips();
    changed(picked);
    if (open()) drawList();
  }

  function close() {
    list.hidden = true;
    lit = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function onKey(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open()) drawList();
      lit = moveLit(lit, event.key === "ArrowDown" ? 1 : -1, offers().length);
      drawList();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (open()) list.children[Math.max(lit, 0)]?.click();
    } else if (event.key === "Escape" && open()) {
      event.preventDefault();
      event.stopPropagation(); // the dialog stays
      close();
    } else if (event.key === "Backspace" && input.value === "" && picked.length > 0) {
      pick(picked.slice(0, -1));
    }
  }

  input.addEventListener("input", (event) => {
    event.stopPropagation(); // typing is not a filter change
    lit = -1;
    drawList();
  });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", onKey);
  const box = root.querySelector(".combo-box");
  const toggle = toggleButton();
  box.append(toggle);
  toggle.addEventListener("mousedown", (event) => event.preventDefault()); // the field keeps focus
  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    input.focus();
    if (open()) close();
    else drawList();
  });
  box.addEventListener("click", () => {
    input.focus();
    drawList();
  });

  return {
    setChoices(names) {
      choices = names;
      if (open()) drawList();
    },
    // Set from outside, without a `changed` call.
    set(tags) {
      picked = tags;
      drawChips();
      if (open()) drawList();
    },
    get: () => picked,
  };
}
