// Runs a room by link on the room page, no BAR account needed. At the start the game opens in the
// page's frame: the host's skirmish page hosts it from window.barRoom, and a friend's plays it as
// a network game through the room, handed over as a game on BAR's server is. A friend who watches
// it gets the viewer instead.

import { pageStorage } from "../../shared/storage.mjs";
import { friendLobby, hostLobby, roomLink, roomSocketUrl } from "./link-lobby.mjs";
import { randomName } from "./link-room.mjs";
import { checkName } from "./name-check.mjs";
import { keepName, keptName } from "./player-name.mjs";
import { mountRoomCard } from "./room-card.mjs";
import { createTabSign, signArrivals } from "./tab-sign.mjs";
import { framedHostAddress, framedSkirmishAddress, framedViewerAddress } from "./viewer-link.mjs";

const ROOM_MS = 500;

export function socketOpener(here, id) {
  return (kind, query) => {
    const socket = new WebSocket(roomSocketUrl(here, id, kind, query));
    socket.binaryType = "arraybuffer";
    return socket;
  };
}

export function openGame(started, { id, here, pages, content, frame, lobby }) {
  if (started.setup) {
    globalThis.barRoom = {
      host: { setup: started.setup, socket: roomSocketUrl(here, id, "host-game"), room: id },
    };
    frame.open(framedHostAddress(here, pages), null, lobby);
    return;
  }
  const game = {
    byLink: true, // the loading screen says it is the host's game, not BAR's server's
    socket: roomSocketUrl(here, id, "game", `?token=${started.token}`),
    script: started.script,
    battle: started.battle,
    content,
    room: id, // skirmish/room-tag.mjs
    shownName: started.watchAs,
  };
  const address = started.watchAs
    ? framedViewerAddress(here, pages)
    : framedSkirmishAddress(here, pages, {});
  frame.open(address, game, lobby);
}

export function nameOf(storage, random = Math.random) {
  const kept = keptName(storage);
  if (kept) return kept;
  const name = randomName(random);
  keepName(storage, name);
  return name;
}

function remembering(lobby, storage) {
  const rename = lobby.rename;
  lobby.rename = async (name) => {
    await rename(name);
    keepName(storage, name);
  };
  return lobby;
}

// Each change the room refuses is skipped.
export async function applySetup(lobby, { map, faction, ais, open }) {
  if (open) lobby.setListed(true);
  const changes = [
    ...(map ? [() => lobby.change({ kind: "map", map })] : []),
    ...(faction ? [() => lobby.setStatus({ faction })] : []),
    ...ais.map(
      ({ ai, ally }) =>
        () =>
          lobby.change({ kind: "add-ai", ai, ally }),
    ),
  ];
  for (const change of changes) await change().catch(() => {});
}

const othersIn = (room) => room.members.filter((m) => m.kind !== "ai" && m.name !== room.me).length;

// The host's Only me, asking first when friends are in the room. False when the host keeps it.
export function aloneWith(lobby, { onAlone, confirm }) {
  return () => {
    const others = othersIn(lobby.room());
    const asked = `Close the room? ${others === 1 ? "The friend in it leaves" : `The ${others} people in it leave`}.`;
    if (others > 0 && !confirm(asked)) return false;
    onAlone(lobby.state());
    return true;
  };
}

export async function runLinkRoom(root, options) {
  const { id, hosting, here, frame, ais, onDone, storage = pageStorage() } = options;
  const link = roomLink(here, id, options.roomPage);
  const name = nameOf(storage);
  let panel = null;
  let timer = null;
  const sign = signArrivals(createTabSign());
  const end = (reason) => {
    clearInterval(timer);
    panel?.clear();
    frame.close();
    onDone(reason);
  };
  const side = {
    open: socketOpener(here, id),
    id,
    link,
    name,
    ais,
    onStart: (started) => {
      options.onGame?.();
      openGame(started, { ...options, id, lobby });
    },
    onClosed: (reason) => end(reason),
    otherName: () => randomName(), // our name is taken, say by this browser in another tab
    checkName: (asked) => checkName(asked, here),
    checkStart: options.checkStart,
    onChange: () => hosting && sign(lobby.room()),
  };
  const lobby = hosting ? hostLobby(side) : friendLobby(side);
  panel = mountRoomCard(root, lobby, {
    onLeave: async () => end(null),
    onAlone: aloneWith(lobby, { confirm: (text) => globalThis.confirm(text), ...options }),
    thumbs: options.thumbs,
  });
  remembering(lobby, storage);
  // apply Play's setup before the card's first drawing
  if (hosting && options.setup) await applySetup(lobby, options.setup);
  panel.update();
  let map = null;
  timer = setInterval(() => {
    panel.update();
    const room = lobby.room();
    if (!room || room.running || room.map === map) return;
    map = room.map;
    options.onMap?.(map);
  }, ROOM_MS);
  return lobby;
}
