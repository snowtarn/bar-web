// The one way the pages show an unhappy state: a card with a title, a sentence or two and at
// most two actions. Over a replay (`over`) it is centred on the picture. One card at a time.
//   problem: {title, text, actions: [{label, href} | {label, run}]}

import { element, tagEvent } from "./dom.mjs";

function actionElement({ label, href, run }, first) {
  const className = first ? "button primary" : "button";
  const item = first ? "problem_primary" : "problem_secondary";
  if (href) return tagEvent(element("a", { className, href }, [label]), "link", { item });
  const button = tagEvent(element("button", { type: "button", className }, [label]), "button", {
    item,
  });
  button.addEventListener("click", run);
  return button;
}

function problemCard({ title, text, actions = [] }, { over = false } = {}) {
  return element(
    "section",
    { className: over ? "problem-card ui over" : "problem-card", role: "alert" },
    [
      element("h2", {}, [title]),
      element("p", {}, [text]),
      element(
        "div",
        { className: "actions" },
        actions.slice(0, 2).map((a, i) => actionElement(a, i === 0)),
      ),
    ],
  );
}

export function showProblem(root, problem, options = {}) {
  clearProblem(root);
  const card = problemCard(problem, options);
  root.append(card);
  return card;
}

export function clearProblem(root) {
  for (const card of root.querySelectorAll(".problem-card")) card.remove();
}
