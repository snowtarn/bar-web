// A room by link's host and friend sides, each as a lobby for the room view. The host keeps the
// room and sends it to the friends after every change. Friends send requests to the host.
// Ref: bar-infra workers/site/src/rooms.mjs, a Durable Object per room

import { PingSamples, trackPings } from "../../usage/ping-summary.mjs";
import { filled } from "../skirmish/solo-lobby.mjs";
import {
  createRoom,
  friendAsked,
  friendJoined,
  friendLeft,
  listingOf,
  loadingOf,
  ownerChanged,
  renamed,
  said,
  startedGame,
  startPlan,
  statusOf,
  viewOf,
  withFittingMap,
} from "./link-room.mjs";
import { socketPings } from "./socket-ping.mjs";

const ID_LETTERS = "abcdefghijklmnopqrstuvwxyz234567";
const ID_LENGTH = 20;

// 20 base32 letters, 100 bits.
export function newRoomId(random = (bytes) => crypto.getRandomValues(bytes)) {
  const bytes = random(new Uint8Array(ID_LENGTH));
  return Array.from(bytes, (b) => ID_LETTERS[b % ID_LETTERS.length]).join("");
}

// A friend's password on the game server.
export const newSecret = (random) => newRoomId(random).slice(0, 12);

export function roomSocketUrl(href, id, kind, query = "") {
  const url = new URL(`/rooms/${id}/${kind}${query}`, href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

// The same for host and friends. Without a room page, as in the repository, it is ?room=<id>.
export function roomLink(href, id, roomPage = null) {
  if (roomPage) return new URL(`${roomPage}/${id}`, href).href;
  const url = new URL(href);
  url.search = `?room=${id}`;
  url.hash = "";
  return url.href;
}

const ROOM_ID = /^[a-z2-7]{20}$/;

export function roomIdOf(href, roomPage = null) {
  const id = namedRoom(href, roomPage);
  return id && ROOM_ID.test(id) ? id : null;
}

// May be no valid id at all.
function namedRoom(href, roomPage) {
  const url = new URL(href);
  const prefix = roomPage ? `${roomPage}/` : null;
  const named =
    prefix && url.pathname.startsWith(prefix)
      ? url.pathname.slice(prefix.length)
      : url.searchParams.get("room");
  return named || null;
}

export function newRoomAddress(href, roomPage = null) {
  if (roomPage) return new URL(roomPage, href).href;
  const url = new URL(href);
  url.searchParams.delete("room");
  url.hash = "";
  return url.href;
}

// `hostedId` survives a reload, so the host hosts its room again. A link cut short opens none.
export function roomToOpen(href, roomPage, hostedId, newId = newRoomId) {
  const named = roomIdOf(href, roomPage);
  if (!named && namedRoom(href, roomPage)) return { id: null, hosting: false };
  if (!named) return { id: newId(), hosting: true };
  return { id: named, hosting: named === hostedId };
}

const parsed = (data) => {
  try {
    return typeof data === "string" ? JSON.parse(data) : null;
  } catch {
    return null;
  }
};

// The public list drops an entry after 90 s without a word.
export const LISTING_MS = 30_000;

export const CONNECTION_LOST = "The connection to the room was lost.";
export const HOST_GONE = "The room closed because its host left.";
// The browser does not say why a socket was refused, so one text covers both causes.
export const NOT_OPEN =
  "This room is not open. Its host may have closed it, or the link is incomplete.";

// The room socket's round trips, told once a minute (a page has one room at a time).
const roomPings = new PingSamples();
let roomPingsTracked = false;

function pingsOf(socket) {
  if (!roomPingsTracked) trackPings("room", "room", roomPings);
  roomPingsTracked = true;
  return socketPings(socket, roomPings);
}

// A WebSocket refuses to send before it opens, so earlier messages are held until then.
export function heldSender(socket) {
  const held = [];
  socket.addEventListener?.("open", () => {
    for (const text of held.splice(0)) socket.send(text);
  });
  return (message) => {
    const text = JSON.stringify(message);
    if (socket.readyState === CONNECTING) held.push(text);
    else socket.send(text);
  };
}
const CONNECTING = 0; // WebSocket.CONNECTING

// A publicly listed room tells the list of each change, and every LISTING_MS.
export function hostLobby({
  open,
  id,
  link,
  name,
  ais,
  onStart,
  onClosed = () => {},
  checkName = async () => null,
  every = setInterval,
  stopEvery = clearInterval,
}) {
  const socket = open("host", "");
  let left = false; // then the socket's close is no news
  let state = createRoom(id, name);
  let me = name;
  let error;
  let keepListed = null; // timer while listed
  const send = heldSender(socket);
  const pings = pingsOf(socket);
  const list = () => keepListed && send(listingOf(state, me));
  const share = () => {
    send({ type: "state", room: state });
    list();
  };
  const setListed = (on) => {
    if (on === !!keepListed) return;
    if (keepListed) stopEvery(keepListed);
    keepListed = on ? every(list, LISTING_MS) : null;
    if (on) list();
    else send({ type: "unlist" });
  };
  const update = (next) => {
    state = withFittingMap(state, next);
    share();
  };

  socket.onmessage = (event) => {
    if (pings.pong(event.data)) return;
    const message = parsed(event.data);
    if (!message) return;
    if (message.type === "joined") update(friendJoined(state, message.peer, message.name));
    else if (message.type === "left") update(friendLeft(state, message.peer));
    else if (message.type === "name" && Number.isInteger(message.from)) renameFriend(message);
    else if (Number.isInteger(message.from)) update(friendAsked(state, message.from, message));
  };
  const renameFriend = async (message) => {
    if (await checkName(message.name)) return;
    update(friendAsked(state, message.from, message));
  };
  socket.onclose = () => {
    pings.stop();
    if (keepListed) stopEvery(keepListed);
    keepListed = null;
    if (!left) onClosed(CONNECTION_LOST);
  };

  return {
    link: id,
    room: (since = 0) => viewOf(state, me, { owner: true, ais, error, since, link }),
    setListed,
    listed: () => !!keepListed,
    // Only me takes Play's choices from it
    state: () => state,
    fill: async (key) => {
      state = withFittingMap(state, filled(state, key), { strict: true });
      share();
    },
    say: async (text) => update(said(state, me, text)),
    setStatus: async (status) => update(statusOf(state, me, status)),
    setLoading: async (share) => update(loadingOf(state, me, share)),
    rename: async (next) => {
      const problem = await checkName(next);
      if (problem) throw new Error(problem);
      const after = renamed(state, 0, next);
      if (after === state) throw new Error("That name is someone else's in the room.");
      me = next;
      update(after);
    },
    vote: async () => {},
    change: async (request) => {
      try {
        update(ownerChanged(state, request, ais));
        error = undefined;
      } catch (thrown) {
        error = thrown.message;
        throw thrown;
      }
    },
    start: async () => {
      const plan = startPlan(state, () => newSecret());
      update(startedGame(state));
      for (const friend of plan.friends)
        send({ type: "start", to: friend.peer, script: friend.script, battle: plan.battle });
      onStart({ setup: plan.setup });
    },
    ended: () => update({ ...state, running: false }),
    leave: async () => {
      left = true;
      socket?.close();
    },
  };
}

// A refused join, most likely a name taken by the same browser in another tab, is tried once more
// with `otherName()`.
export function friendLobby({
  open,
  id,
  link,
  name,
  onStart,
  onClosed = () => {},
  otherName,
  checkName = async () => null,
}) {
  let socket = null;
  let pings = null;
  let left = false; // then the socket's close is no news
  let state = null;
  let token = null;
  let peer = null;
  let me = name; // as the host's room last named us
  let retry = otherName;
  const send = (message) => socket.send(JSON.stringify(message));
  const take = (message) => {
    if (message?.type === "welcome") ({ token, peer } = message);
    else if (message?.type === "state") {
      state = message.room;
      me = state.members?.find((m) => m.peer === peer)?.name ?? me;
    } else if (message?.type === "start")
      onStart({ script: message.script, battle: message.battle, token });
  };
  const join = (as) => {
    socket = open("player", `?name=${encodeURIComponent(as)}`);
    pings?.stop();
    pings = pingsOf(socket);
    socket.onmessage = (event) => pings.pong(event.data) || take(parsed(event.data));
    socket.onclose = () => {
      pings.stop();
      if (left) return;
      if (peer !== null) return onClosed(HOST_GONE);
      if (!retry) return onClosed(NOT_OPEN);
      me = retry();
      retry = null;
      join(me);
    };
  };
  join(name);

  return {
    link: id,
    room: (since = 0) =>
      state ? viewOf(state, me, { owner: false, ais: [], since, link }) : undefined,
    say: async (text) => send({ type: "say", text }),
    // The host's next room says whether it took the name.
    rename: async (next) => {
      const problem = await checkName(next);
      if (problem) throw new Error(problem);
      send({ type: "name", name: next });
    },
    setStatus: async (status) => send({ type: "status", ...status }),
    setLoading: async (share) => send({ type: "loading", share }),
    vote: async () => {},
    change: async () => {
      throw new Error("Only the room host can change this.");
    },
    start: async () => {
      throw new Error("the room's host starts the game");
    },
    leave: async () => {
      left = true;
      socket.close();
    },
  };
}

// A Worker with rooms answers a plain request with 426 Expected a WebSocket. Ref: bar-infra rooms.mjs
export async function roomsOffered(href, fetcher = fetch) {
  try {
    const answer = await fetcher(new URL(`/rooms/${"a".repeat(20)}/host`, href));
    return answer.status === 426;
  } catch {
    return false;
  }
}
