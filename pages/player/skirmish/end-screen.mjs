// The card over the dimmed game when a skirmish ends.

import { element } from "../../ui/dom.mjs";
import { allyTeamName, unnamedTeamName } from "../ui/team-name.mjs";

const TITLES = {
  won: "Victory",
  lost: "Defeat",
  ended: "Game closed",
  "host-ended": "Game closed",
};
const LINES = {
  won: "Every enemy team is out.",
  lost: "Your team is out.",
  ended: "The game was quit, or closed without a winner.", // the engine ended well: BAR's Quit
  "host-ended": "The host ended the game.", // a room by link's friend (room-end.mjs)
};

export function endText(result, time) {
  return { title: TITLES[result], line: `${LINES[result]} Game time ${time}.` };
}

export function standingLines(standing, names) {
  return standing.map(({ allyTeam, teams, out }) => {
    const who = teams.map((id) => names[id] ?? unnamedTeamName(id)).join(", ");
    return `${allyTeam === 0 ? "Your team" : allyTeamName(allyTeam)} (${who}): ${out ? "out" : "alive"}`;
  });
}

export function showEndScreen(
  root,
  { result, time, playAgain, againLabel = "Play again", newGame, replaysHref, lines = [] },
) {
  const { title, line } = endText(result, time);
  const again = element("button", {
    type: "button",
    className: "button primary",
    textContent: againLabel,
  });
  again.addEventListener("click", playAgain);
  const actions = [again];
  if (newGame) actions.push(actionButton("New game", newGame));
  if (replaysHref)
    actions.push(
      element("a", { className: "button", href: replaysHref, textContent: "Watch replays" }),
    );
  const card = element("section", { className: `problem-card over end-card ${result}` }, [
    element("h2", { textContent: title }),
    element("p", { textContent: line }),
    ...(lines.length > 0
      ? [
          element(
            "ul",
            { className: "standings" },
            lines.map((l) => element("li", { textContent: l })),
          ),
        ]
      : []),
    element("div", { className: "actions" }, actions),
  ]);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", title);
  root.append(element("div", { className: "end-scrim" }), card);
  again.focus();
  return card;
}

function actionButton(text, onClick) {
  const b = element("button", { type: "button", className: "button", textContent: text });
  b.addEventListener("click", onClick);
  return b;
}
