// A room's players and chat on its game's loading screen, polled from the room's lobby until the
// loading screen is gone.

import { element } from "../../ui/dom.mjs";
import { mountChat } from "../spectate/room-chat.mjs";
import { memberStatus } from "../spectate/room-model.mjs";

const ROOM_MS = 500; // a line said shows this soon
const LOAD_STEP = 5; // the room is told of this page's load in steps of this many percent

// Once the game runs a room by link reports each player's load (link-room.mjs loadingOf).
export function playerText(member, me, running = false) {
  const name = member.name === me ? `${member.name} (you)` : member.name;
  if (running && Number.isFinite(member.loading))
    return member.loading < 100 ? `${name} · loading ${member.loading} %` : `${name} · loaded`;
  const { ring } = memberStatus(member);
  return ring === undefined ? name : `${name} · downloading ${ring} %`;
}

export function playerLines(room) {
  return room.members
    .filter((m) => m.kind === "player" || m.kind === "ai")
    .map((m) => ({ text: playerText(m, room.me, room.running), me: m.name === room.me }));
}

// Each stage an equal part.
export function loadShare(stages) {
  if (stages.length === 0) return 0;
  return Math.floor((stages.reduce((sum, s) => sum + s.fill, 0) / stages.length) * 100);
}

// The screen, also telling the room how far this page's load is.
export function reportingLoad(screen, setLoading) {
  let told = -LOAD_STEP;
  const tell = (share) => {
    if (share < 100 && share - told < LOAD_STEP) return;
    told = share;
    setLoading(share)?.catch?.(() => {}); // the room may be gone: the game goes on
  };
  return {
    ...screen,
    update(snap, history) {
      screen.update(snap, history);
      if (!snap.error) tell(Math.min(99, loadShare(snap.stages)));
    },
    remove() {
      screen.remove();
      tell(100);
    },
  };
}

function playerList(lines) {
  return lines.map(({ text, me }) =>
    element("li", { className: me ? "me" : "", textContent: text }),
  );
}

// Whether a room's players got further, by their lines, since the last call.
export function progressWatch() {
  let before = null;
  return (lines) => {
    const now = lines.map(({ text }) => text).join("\n");
    const moved = before !== null && now !== before;
    before = now;
    return moved;
  };
}

// `onProgress`: a player of the room got further with their load.
export function mountLoadRoom(
  slot,
  lobby,
  { onProgress = () => {}, every = setInterval, stop = clearInterval } = {},
) {
  const players = element("ul", { className: "load-players", ariaLabel: "Players" });
  const talk = element("div", { className: "load-chat room-chat" }); // the room card's chat
  const panel = element("section", { className: "load-room", ariaLabel: "The room" }, [
    players,
    talk,
  ]);
  slot.append(panel);
  const chat = mountChat(talk, lobby);
  let said = 0;
  let timer = null;
  const progressed = progressWatch();
  const update = () => {
    if (!panel.isConnected) return stop(timer);
    const room = lobby.room(said);
    if (!room) return;
    said = room.said ?? said;
    chat.update(room);
    const lines = playerLines(room);
    players.replaceChildren(...playerList(lines));
    if (progressed(lines)) onProgress();
  };
  update();
  timer = every(update, ROOM_MS);
}
