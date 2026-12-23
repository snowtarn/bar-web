// The Quick match card on the Open games page. It draws a QuickMatch's view (quick-session.mjs).

import { DomWriter, element, tagTracked } from "../../ui/dom.mjs";

const twoDigits = (n) => String(n).padStart(2, "0");
const clock = (seconds) => `${Math.floor(seconds / 60)}:${twoDigits(seconds % 60)}`;

// The card's texts for a view.
export function cardTexts({ phase, waited, startsIn, other }) {
  if (phase === "looking")
    return { line: "Looking for a player", count: clock(waited), action: "Cancel" };
  if (phase === "starting")
    return { line: `Against ${other}`, count: `Starting in ${startsIn}`, action: "Cancel" };
  return { line: "1v1 against another player", count: "", action: "Find a game" };
}

export function mountQuickCard(section, { play, onPress, onCancel, onSkirmish }) {
  const line = element("p", { className: "quick-line", role: "status" });
  const count = element("p", { className: "quick-count" });
  const button = tagTracked(element("button", { type: "button" }), "quick_match");
  const link = tagTracked(
    element("a", { href: play, textContent: "Play a skirmish against AI" }),
    "quick_match",
  );
  const suggestion = element("p", { className: "quick-more" }, ["Nobody yet. ", link]);
  const problem = element("p", { className: "quick-more", role: "alert" });
  link.addEventListener("click", onSkirmish);
  let looking = false;
  button.addEventListener("click", () => (looking ? onCancel() : onPress()));
  section.replaceChildren(
    element("h2", { textContent: "Quick match" }),
    line,
    count,
    button,
    suggestion,
    problem,
  );
  const writer = new DomWriter();
  return (view) => {
    const texts = cardTexts(view);
    looking = texts.action === "Cancel";
    writer.text(line, texts.line);
    writer.text(count, texts.count);
    writer.text(button, texts.action);
    writer.text(problem, view.problem ?? "");
    button.className = looking ? "play-link quiet" : "play-link";
    section.dataset.phase = view.phase;
    suggestion.hidden = !view.suggest;
    problem.hidden = !view.problem;
  };
}
