// The lobby room's chat. The autohost's lines are set apart, since it speaks there about votes,
// balance and the start. The page never says anything on its own.

import { element } from "../../ui/dom.mjs";

const KEPT = 200;

// An action is a SAIDBATTLEEX line.
export function lineClass(line, me) {
  const classes = [line.host ? "host" : line.user === me ? "mine" : "player"];
  if (line.ex && !line.host) classes.push("action");
  return classes.join(" ");
}

// The autohost's lines carry a leading "* ".
export const shownText = (line) => (line.host ? line.text.replace(/^\* /, "") : line.text);

function lineItem(line, me) {
  return element("li", { className: lineClass(line, me) }, [
    element("span", { className: "who", textContent: line.user }),
    element("span", { className: "text", textContent: shownText(line) }),
  ]);
}

function build(container) {
  const lines = element("ol", { className: "lines", ariaLabel: "Room chat", ariaLive: "polite" });
  const input = element("input", {
    type: "text",
    name: "message",
    maxLength: 1000,
    placeholder: "Message the room",
    autocomplete: "off",
    ariaLabel: "Message to the room",
  });
  const send = element("button", { type: "submit", textContent: "Send" });
  const problem = element("p", { className: "note", hidden: true });
  const form = element("form", { className: "say" }, [input, send]);
  container.replaceChildren(lines, form, problem);
  return { lines, form, input, problem };
}

export function mountChat(container, lobby) {
  const ui = build(container);
  const atBottom = () => ui.lines.scrollHeight - ui.lines.scrollTop - ui.lines.clientHeight < 24;

  ui.form.onsubmit = (event) => {
    event.preventDefault();
    try {
      lobby.say(ui.input.value);
      ui.input.value = "";
      ui.problem.hidden = true;
    } catch (error) {
      ui.problem.textContent = error.message;
      ui.problem.hidden = false;
    }
  };

  const update = (room) => {
    if (room.lines.length === 0) return;
    const follow = atBottom();
    ui.lines.append(...room.lines.map((line) => lineItem(line, room.me)));
    while (ui.lines.children.length > KEPT) ui.lines.firstChild.remove();
    if (follow) ui.lines.scrollTop = ui.lines.scrollHeight;
  };

  const clear = () => {
    ui.lines.replaceChildren();
    ui.problem.hidden = true;
  };
  return { update, clear };
}
