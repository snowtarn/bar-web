// The autohost's vote panel, as BAR's lobby shows it. The result stays a while after it ends.

import { element } from "../../ui/dom.mjs";
import { mine, voteResultText, voteSummary } from "./room-model.mjs";

const RESULT_MS = 8000;

function meter(kind, count, needed) {
  const bar = element("span", { className: `meter ${kind}` }, [element("span")]);
  const share = needed ? Math.min(1, count / needed) : 0;
  bar.firstChild.style.width = `${Math.round(share * 100)}%`;
  const text = needed ? `${count} of ${needed}` : String(count);
  return element("span", { className: "tally" }, [
    element("span", { className: "label", textContent: kind === "yes" ? "Yes" : "No" }),
    bar,
    element("span", { className: "figures", textContent: text }),
  ]);
}

function choiceButton(label, choice, summary, canVote, vote) {
  const chosen = summary.mine === choice;
  const button = element("button", {
    type: "button",
    className: chosen ? "choice chosen" : "choice quiet",
    textContent: label,
    disabled: !canVote || summary.mine !== null,
  });
  button.onclick = () => vote(choice);
  return button;
}

function question(summary) {
  const caller = summary.caller ? `${summary.caller} asks: ` : "";
  const left = summary.seconds === null ? "" : ` · ${summary.seconds} s`;
  return element("div", { className: "ask" }, [
    element("span", { className: "caller", textContent: caller }),
    element("strong", { textContent: summary.title }),
    element("span", { className: "left", textContent: left }),
  ]);
}

// `now` in ms.
export function renderVote(container, room, now, { vote }) {
  const running = room.vote ? voteSummary(room.vote, now) : null;
  const ended = !running && room.lastVote && now - room.lastVote.readAt < RESULT_MS;
  container.hidden = !running && !ended;
  const key = JSON.stringify([running, ended && room.lastVote]);
  if (container.dataset.key === key) return;
  container.dataset.key = key;
  if (running) {
    const canVote = mine(room)?.kind === "player";
    const note = canVote
      ? []
      : [element("span", { className: "note", textContent: "Players vote." })];
    container.className = "room-vote running";
    container.replaceChildren(
      question(running),
      meter("yes", running.yes, running.yesNeeded),
      meter("no", running.no, running.noNeeded),
      choiceButton("Yes", "yes", running, canVote, vote),
      choiceButton("No", "no", running, canVote, vote),
      ...note,
    );
  } else if (ended) {
    container.className = `room-vote ended ${room.lastVote.result}`;
    container.replaceChildren(element("span", { textContent: voteResultText(room.lastVote) }));
  }
}
