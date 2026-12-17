// Our own card in the room: name, state, team and faction. A choice only asks the lobby, and the
// room's next update shows what it took. The card stays put while we type a new name.

import { element } from "../../ui/dom.mjs";
import { mine, shownStatus, teamsOf } from "./room-model.mjs";
import { statusMark } from "./room-teams.mjs";

const WATCHING = "watch";

// No watching in Play's room of one: a skirmish is played.
export function placeChoices(room) {
  const teams = teamsOf(room).teams.map((t) => ({
    value: String(t.ally),
    label: `Team ${t.ally + 1}`,
  }));
  return room.solo ? teams : [...teams, { value: WATCHING, label: "Watching" }];
}

export const placeStatus = (value) =>
  value === WATCHING ? { player: false } : { player: true, ally: Number(value) };

function select(label, choices, value, onchange, disabled) {
  const e = element(
    "select",
    { className: "you-pick", disabled },
    choices.map((c) => element("option", { value: c.value, textContent: c.label })),
  );
  e.setAttribute("aria-label", label);
  e.value = value;
  e.onchange = () => onchange(e.value);
  return e;
}

// Renaming works in a room by link and in Play's room of one.
function nameButton(room, startEditing) {
  const name = element("span", { className: "you-name", textContent: room.me });
  if (!(room.link || room.renamable) || room.running) return name;
  const button = element(
    "button",
    { type: "button", className: "you-name-edit", title: "Change your name" },
    [name, element("span", { className: "pen", textContent: "✎" })],
  );
  button.onclick = startEditing;
  return button;
}

function nameForm(room, rename, done) {
  const input = element("input", { className: "you-name-input", value: room.me, maxLength: 24 });
  input.setAttribute("aria-label", "Your name");
  input.spellcheck = false;
  const problem = element("p", { className: "you-problem", hidden: true });
  const form = element("form", { className: "you-rename" }, [
    input,
    element("button", { type: "submit", textContent: "Save" }),
    problem,
  ]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    try {
      await rename(input.value.trim());
      done();
    } catch (thrown) {
      problem.textContent = thrown.message;
      problem.hidden = false;
      input.focus();
    }
  };
  input.onkeydown = (event) => {
    if (event.key === "Escape") done();
  };
  queueMicrotask(() => input.select());
  return form;
}

export function mountYou(container, lobby, { attempt }) {
  let editing = false;
  let last = null;
  const status = (change) => attempt(() => lobby.setStatus(change))();
  const draw = (room) => {
    const me = mine(room);
    const done = () => {
      editing = false;
      draw(last);
    };
    const head = editing
      ? nameForm(room, (name) => lobby.rename(name), done)
      : element("div", { className: "you-head" }, [
          nameButton(room, () => {
            editing = true;
            draw(room);
          }),
          statusMark(shownStatus(room, me ?? {})),
        ]);
    const place = me?.kind === "player" ? String(me.ally ?? 0) : WATCHING;
    const picks = [
      select("Your team", placeChoices(room), place, (v) => status(placeStatus(v)), room.running),
    ];
    const factions = room.factions ?? [];
    if (factions.length > 0 && me?.kind === "player")
      picks.push(
        select(
          "Your faction",
          factions.map((f) => ({ value: f, label: f })),
          me.faction ?? factions[0],
          (faction) => status({ faction }),
          room.running,
        ),
      );
    container.replaceChildren(head, element("div", { className: "you-picks" }, picks));
  };
  return {
    show(room) {
      last = room;
      if (!editing) draw(room);
    },
  };
}
