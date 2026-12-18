// The interface's short help as a card (help-model.mjs): "Got it" closes it for good in this
// browser; the gear menu's "How to use" shows it again.

import { element } from "../../ui/dom.mjs";
import { helpLines, helpSeen, rememberHelpSeen } from "./help-model.mjs";

function buildCard(touch, steps, close) {
  const rows = helpLines({ touch, steps }).map(([what, how]) =>
    element("li", {}, [element("b", { textContent: what }), element("span", { textContent: how })]),
  );
  const done = element("button", { type: "button", className: "got-it", textContent: "Got it" });
  done.addEventListener("click", close);
  return element(
    "div",
    { id: "help", className: "ui view", role: "dialog", ariaLabel: "How to use", hidden: true },
    [element("h2", { textContent: "How to use" }), element("ul", {}, rows), done],
  );
}

export function mountHelp(root, { touch, steps = false, storage, mode = "first" }) {
  const hide = () => {
    card.hidden = true;
    rememberHelpSeen(storage);
  };
  const card = buildCard(touch, steps, hide);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  root.append(card);
  const show = () => {
    card.hidden = false;
    card.querySelector(".got-it")?.focus({ preventScroll: true });
  };
  if (mode === "asked" || (mode === "first" && !helpSeen(storage))) show();
  return {
    show,
    hide,
    get shown() {
      return !card.hidden;
    },
  };
}
