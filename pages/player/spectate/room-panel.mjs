// The room we are in, as one panel in place of the lists. On a narrow screen the game and the chat
// are two tabs. It follows the lobby and says nothing of its own.

import { element } from "../../ui/dom.mjs";
import { renderBar, renderStart } from "./room-bar.mjs";
import { mountChat } from "./room-chat.mjs";
import { mountMapPick } from "./room-map-pick.mjs";
import { mountMinimap, pictureOf } from "./room-minimap.mjs";
import { viewKey } from "./room-model.mjs";
import { refreshFacts, renderTeams } from "./room-teams.mjs";
import { renderVote } from "./room-vote.mjs";
import { mountYou } from "./room-you.mjs";

function build(panel) {
  const bar = element("header", { className: "room-bar" });
  const views = element("nav", { className: "room-views" });
  views.setAttribute("aria-label", "Room");
  const vote = element("div", { className: "room-vote", hidden: true });
  const problem = problemLine();
  const game = element("div", { className: "room-game" });
  const chat = element("div", { className: "room-chat" });
  const body = element("div", { className: "room-body" }, [problem, vote, game, chat]);
  const foot = element("footer", { className: "room-foot" });
  panel.replaceChildren(bar, views, body, foot);
  panel.dataset.view = "game";
  return { bar, views, vote, problem, game, chat, foot };
}

export const problemLine = () => element("p", { className: "note room-problem", hidden: true });

export function attempter(problem) {
  return (request) => async () => {
    try {
      await request();
      problem.hidden = true;
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
  };
}

// `underMap` are the card's own rows, kept beside the teams so that a long list does not push them
// out of sight.
export function mountRoomGame(game, lobby, { thumbs, attempt, underMap = [] }) {
  const youCard = element("section", { className: "room-you" });
  youCard.setAttribute("aria-label", "You");
  const minimapBox = element("div", { className: "room-minimap" });
  const mapPick = element("div", { className: "room-map-pick", hidden: true });
  const teams = element("div", { className: "room-teams" });
  game.replaceChildren(
    youCard,
    element("div", { className: "room-map" }, [minimapBox, mapPick, ...underMap]),
    teams,
  );
  const minimap = mountMinimap(minimapBox, (map) => pictureOf(map, { thumbs }));
  const change = (request) => attempt(() => lobby.change(request))();
  const pick = mountMapPick(mapPick, { thumbs, choose: (map) => change({ kind: "map", map }) });
  const you = mountYou(youCard, lobby, { attempt });
  minimapBox.addEventListener("click", pick.open);
  return {
    draw(room) {
      you.show(room);
      renderTeams(teams, room, { change });
      minimap.update(room.map, room.rects);
      pick.show(room);
      minimapBox.classList.toggle("picks", pick.offered);
      minimapBox.title = pick.offered ? "Change map" : "";
    },
    refresh: (room) => refreshFacts(teams, room),
  };
}

// Play's setup as a room of one (skirmish/solo-lobby.mjs).
export function mountSoloRoom(panel, lobby, { thumbs, underMap }) {
  const problem = problemLine();
  const game = element("div", { className: "room-game" });
  panel.replaceChildren(problem, game);
  const part = mountRoomGame(game, lobby, { thumbs, attempt: attempter(problem), underMap });
  let key = "";
  return {
    update() {
      const room = lobby.room();
      const next = viewKey(room, null);
      if (next === key) return;
      key = next;
      part.draw(room);
    },
  };
}

// CSS shows one view at a time only on a narrow screen. Chat counts lines said while hidden.
function mountViews(panel, nav) {
  let unread = 0;
  const tab = (view, label) => {
    const b = element("button", { type: "button", className: "room-view-tab", textContent: label });
    b.dataset.view = view;
    b.onclick = () => show(view);
    return b;
  };
  const game = tab("game", "Game");
  const chat = tab("chat", "Chat");
  const badge = element("span", { className: "badge", hidden: true });
  chat.append(badge);
  nav.replaceChildren(game, chat);
  const mark = () => {
    for (const b of [game, chat])
      b.setAttribute("aria-pressed", String(b.dataset.view === panel.dataset.view));
    badge.textContent = String(unread);
    badge.hidden = unread === 0;
  };
  function show(view) {
    panel.dataset.view = view;
    if (view === "chat") unread = 0;
    mark();
  }
  mark();
  return {
    said(count) {
      if (count === 0 || panel.dataset.view === "chat") return;
      unread += count;
      mark();
    },
    reset: () => show("game"),
  };
}

export function mountRoom(panel, lobby, options) {
  const { progress = () => null, onLeave, now = Date.now, thumbs } = options;
  const ui = build(panel);
  const views = mountViews(panel, ui.views);
  const chat = mountChat(ui.chat, lobby);
  let shown = { battle: null, key: "", said: 0 };
  const attempt = attempter(ui.problem);
  const act = {
    ready: (ready) => attempt(() => lobby.setStatus({ ready }))(),
    start: attempt(() => lobby.start()),
    watch: attempt(() => lobby.change({ kind: "watch" })),
    leave: attempt(async () => {
      await lobby.leave();
      await onLeave();
    }),
  };
  const game = mountRoomGame(ui.game, lobby, { thumbs, attempt });

  const clear = () => {
    panel.hidden = true;
    shown = { battle: null, key: "", said: 0 };
    chat.clear();
    views.reset();
  };

  // redraw only when the room changed, not every tick
  const draw = (room, title) => {
    const key = viewKey(room, progress());
    if (key === shown.key) return;
    shown.key = key;
    renderBar(ui.bar, room, { title, act });
    renderStart(ui.foot, room, { progress: progress(), act });
    game.draw(room);
  };

  const update = () => {
    const room = lobby.room(shown.battle === null ? 0 : shown.said);
    if (!room) return clear();
    if (room.battle !== shown.battle) {
      clear();
      shown.battle = room.battle;
      return update();
    }
    panel.hidden = false;
    draw(room, room.title);
    showError(room.error);
    renderVote(ui.vote, room, now(), { vote: (choice) => attempt(() => lobby.vote(choice))() });
    chat.update(room);
    views.said(room.lines.filter((line) => line.user !== room.me).length);
    shown.said = room.said;
  };

  const showError = (error) => {
    if (!error) return;
    ui.problem.textContent = error;
    ui.problem.hidden = false;
  };

  return { update, clear };
}
