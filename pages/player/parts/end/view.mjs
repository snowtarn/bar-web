// What is in the end card: the title, who won, the next replay, and the ways on from here.

import { element, tagEvent } from "../../../ui/dom.mjs";
import { nextLine } from "./model.mjs";

export const TITLE = "The replay has ended";

function wayElement(way, primary) {
  const className = primary ? "button primary" : "button";
  if (way.href) {
    const link = element("a", { className, href: way.href, textContent: way.label });
    return way.opens ? tagEvent(link, "replay_open", { replay: way.opens, via: "next" }) : link;
  }
  return buttonElement(className, way.label, way.run);
}

function buttonElement(className, textContent, run) {
  const button = element("button", { type: "button", className, textContent });
  button.addEventListener("click", run);
  return button;
}

/** Fills `card` and gives the function that names the winner, or nobody. */
export function fillEndCard(card, { ways, next, onClose }) {
  const winner = element("p", { className: "winner", hidden: true });
  card.replaceChildren(
    element("h2", { textContent: TITLE }),
    winner,
    ...(next ? [element("p", { textContent: nextLine(next) })] : []),
    element("div", { className: "actions" }, [
      ...ways.map((way, i) => wayElement(way, i === 0)),
      buttonElement("button quiet", "Close", onClose),
    ]),
  );
  return (name) => {
    winner.textContent = `${name} won`;
    winner.hidden = name === null;
  };
}
