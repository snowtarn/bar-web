// A room by link drawn as Play's setup card, in the same place, so that Who can join switches
// between Play and the room without the page moving.

import { element } from "../../ui/dom.mjs";
import { field, presetRow, WHO_OPTIONS } from "../skirmish/card-rows.mjs";
import { shareButton } from "./room-bar.mjs";
import { mountChat } from "./room-chat.mjs";
import { mine, startAdvice, viewKey } from "./room-model.mjs";
import { attempter, mountRoomGame, problemLine } from "./room-panel.mjs";

const LIST_FULL = "The list of open games is full. For now only people with the link can join.";
const WATCH_OPTIONS = [
  { value: true, label: "Everyone in the room" },
  { value: false, label: "Nobody" },
];
const NAME_REFUSED =
  "The list of open games does not take your name. Change it above to show your room there.";

// Why the public list does not show the room, null when it does.
function unlistedText(lobby) {
  if (lobby.nameRefused?.()) return NAME_REFUSED;
  return lobby.listFull?.() ? LIST_FULL : null;
}

function button(text, onclick, { primary = false } = {}) {
  const b = element("button", { type: "button", className: "button", textContent: text });
  b.classList.toggle("primary", primary);
  b.onclick = onclick;
  return b;
}

// Start is primary once it can go: at once for the host, once ready for a friend.
export function renderCardFoot(foot, room, { progress, act }) {
  const advice = startAdvice(room, progress);
  const me = mine(room);
  const ready =
    room.owner || room.running || me?.kind !== "player"
      ? []
      : [
          button(me.ready ? "Not ready" : "Ready", () => act.ready(!me.ready), {
            primary: !me.ready,
          }),
        ];
  const primary = advice.enabled && (room.owner || (me?.ready ?? false));
  const start = button(advice.label, advice.watch ? act.watch : act.start, { primary });
  start.classList.add("start");
  start.disabled = !advice.enabled;
  const hint = element("p", { className: "fit-hint", textContent: advice.reason });
  hint.classList.toggle("problem", !advice.enabled);
  foot.replaceChildren(hint, ...ready, start);
}

function build(root, lobby, { attempt, onAlone }) {
  const title = element("h2");
  const actions = element("div", { className: "card-actions" });
  const problem = problemLine();
  const game = element("div", { className: "room-game" });
  const presets = presetRow((key) => attempt(() => lobby.fill(key))());
  const join = { who: lobby.listed?.() ? "anyone" : "link" };
  let was = join.who;
  // onAlone may refuse Only me while friends are in the room: the row then shows the old choice
  const who = field("Who can join", WHO_OPTIONS, join, "who", {}, (value) => {
    if (value === "me" && !onAlone()) {
      join.who = was;
      who.show(was);
      return;
    }
    if (value !== "me") lobby.setListed(value === "anyone");
    was = value;
  });
  const watch = field("Who can watch", WATCH_OPTIONS, { watch: true }, "watch", {}, (value) =>
    lobby.setWatch(value),
  );
  const access = element("div", { className: "room-access" }, [who.element, watch.element]);
  const unlisted = element("p", { className: "fit-hint unlisted", role: "status" });
  unlisted.hidden = true;
  const chat = element("div", { className: "room-chat" });
  const foot = element("div", { className: "actions" });
  const card = element("section", { className: "problem-card over setup-card room-card" }, [
    element("header", {}, [title, actions]),
    element("div", { className: "setup-body" }, [
      element("div", { id: "room-chat", className: "card-room" }, [problem, game]),
      access,
      unlisted,
      element("section", { className: "card-chat" }, [
        element("h3", { textContent: "Chat" }),
        chat,
      ]),
    ]),
    foot,
  ]);
  card.setAttribute("aria-label", "Room");
  root.replaceChildren(card);
  return { card, title, actions, problem, game, presets, access, unlisted, chat, foot };
}

export function mountRoomCard(root, lobby, { thumbs, progress = () => null, onLeave, onAlone }) {
  let ui = null;
  let part = null;
  let chat = null;
  let shown = { battle: null, key: "", said: 0 };
  let attempt = null;
  const act = {
    ready: (ready) => attempt(() => lobby.setStatus({ ready }))(),
    start: () => attempt(() => lobby.start())(),
    watch: () => attempt(() => lobby.change({ kind: "watch" }))(),
    leave: () =>
      attempt(async () => {
        await lobby.leave();
        await onLeave();
      })(),
  };
  const open = () => {
    ui = build(root, lobby, { attempt: (request) => attempt(request), onAlone });
    attempt = attempter(ui.problem);
    part = mountRoomGame(ui.game, lobby, { thumbs, attempt, underMap: [ui.presets] });
    chat = mountChat(ui.chat, lobby);
  };
  const clear = () => {
    root.replaceChildren();
    root.hidden = true;
    ui = null;
    shown = { battle: null, key: "", said: 0 };
  };
  const draw = (room) => {
    const key = viewKey(room, progress());
    if (key === shown.key) return part.refresh(room);
    shown.key = key;
    ui.title.textContent = room.title;
    ui.actions.replaceChildren(shareButton(room, "button"), button("Leave", act.leave));
    const hosting = room.owner && !room.running;
    ui.presets.hidden = !hosting;
    ui.access.hidden = !hosting;
    part.draw(room);
    renderCardFoot(ui.foot, room, { progress: progress(), act });
  };
  const update = () => {
    const room = lobby.room(shown.battle === null ? 0 : shown.said);
    if (!room) return clear();
    if (room.battle !== shown.battle) {
      clear();
      open();
      shown.battle = room.battle;
      return update();
    }
    root.hidden = false;
    draw(room);
    const unlisted = unlistedText(lobby);
    ui.unlisted.hidden = ui.access.hidden || unlisted === null;
    if (ui.unlisted.textContent !== (unlisted ?? "")) ui.unlisted.textContent = unlisted ?? "";
    if (room.error) {
      ui.problem.textContent = room.error;
      ui.problem.hidden = false;
    }
    chat.update(room);
    shown.said = room.said;
  };
  return { update, clear };
}
