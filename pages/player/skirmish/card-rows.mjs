// Rows of choice buttons shared by the setup cards of Play and of a room by link.

import { element } from "../../ui/dom.mjs";
import { TEAM_PRESETS } from "./teams.mjs";

export const WHO_OPTIONS = [
  { value: "me", label: "Only me" },
  { value: "link", label: "Friends with the link" },
  { value: "anyone", label: "Anyone" },
];

// A row of buttons with one pressed. With `noted` the disable reasons are also written under the
// row, since a disabled button shows no tooltip.
export function optionRow(
  options,
  current,
  onPick,
  { allow = () => true, unavailable = () => null, dim = () => null, noted = false } = {},
) {
  const buttons = options.map(({ value, label, note, off, title }) => {
    const button = element("button", { type: "button", className: "button choice", title }, [
      element("span", { className: "name", textContent: label }),
    ]);
    if (note) button.append(element("small", { textContent: note }));
    button.addEventListener("click", () => onPick(value));
    return { value, button, off, title };
  });
  const show = (value) => {
    for (const b of buttons) b.button.setAttribute("aria-pressed", String(b.value === value));
  };
  show(current);
  const note = element("p", { className: "choices-note", hidden: true });
  return {
    row: element(
      "div",
      { className: "choices" },
      buttons.map((b) => b.button),
    ),
    note,
    show,
    reveal(value) {
      buttons.find((b) => b.value === value)?.button.scrollIntoView({ block: "center" });
    },
    refresh() {
      const reasons = new Set();
      for (const { value, button, off, title } of buttons) {
        const reason = off ?? unavailable(value);
        const dimmed = dim(value);
        button.hidden = !allow(value);
        button.disabled = !!reason;
        button.classList.toggle("misfit", !!dimmed);
        button.title = reason ?? dimmed ?? title ?? "";
        if (!off && reason && !button.hidden) reasons.add(reason); // a situation, not a rule
      }
      note.textContent = [...reasons].join(" ");
      note.hidden = !noted || reasons.size === 0;
    },
  };
}

export const group = (title, row) =>
  element("div", { className: "choice-field", role: "group" }, [
    element("h3", { textContent: title }),
    row,
  ]);

// A titled optionRow bound to choices[key].
export function field(title, options, choices, key, rules, onPick = () => {}) {
  const { row, show, refresh, reveal } = optionRow(
    options,
    choices[key],
    (value) => {
      choices[key] = value;
      show(value);
      onPick(value);
    },
    rules,
  );
  refresh();
  return { element: group(title, row), refresh, show, reveal };
}

// Each preset fills the room's teams with AIs.
export function presetRow(fill) {
  const buttons = TEAM_PRESETS.map(({ key, label }) => {
    const button = element("button", {
      type: "button",
      className: "button choice quiet",
      textContent: label,
    });
    button.addEventListener("click", () => fill(key));
    return button;
  });
  return group("Quick teams", element("div", { className: "choices presets" }, buttons));
}
