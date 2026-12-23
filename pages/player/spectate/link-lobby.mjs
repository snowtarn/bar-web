// A room by link's host and friend sides, each as a lobby for the room view. The host keeps the
// room and sends it to the friends after every change. Friends send requests to the host.
// Ref: bar-infra workers/site/src/rooms.mjs, a Durable Object per room

import { PingSamples, trackPings } from "../../usage/ping-summary.mjs";
import { filled } from "../skirmish/solo-lobby.mjs";
import {
  clientScript,
  createRoom,
  friendAsked,
  friendJoined,
  friendLeft,
  listingOf,
  loadingOf,
  ownerChanged,
  quickRoom,
  quickSeats,
  renamed,
  said,
  startedGame,
  startPlan,
  statusOf,
  viewOf,
  withFittingMap,
  withPings,
} from "./link-room.mjs";
import { NAME_PATH } from "./name-check.mjs";
import { isPing, PingMeter } from "./ping-meter.mjs";
import {
  begunGame,
  endedGame,
  watchedState,
  watcherIn,
  watcherOut,
  watchListing,
  watchOffer,
} from "./room-watch.mjs";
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

// `meter`: what the room shows of them. None count while the page is busy with its own game.
function pingsOf(socket, meter, inGame) {
  if (!roomPingsTracked) trackPings("room", "room", roomPings);
  roomPingsTracked = true;
  return socketPings(socket, (ms) => {
    roomPings.add(ms);
    if (!inGame()) meter.add(ms);
  });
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

// A publicly listed room tells the list of each change, and every LISTING_MS. `quick`: the room is
// a quick match's, on this kind of device (phone, computer). `map`: its name. `onChange`: the room changed.
export function hostLobby({
  open,
  id,
  link,
  name,
  ais,
  quick = null,
  map,
  onStart,
  onChange = () => {},
  onClosed = () => {},
  otherName,
  checkName = async () => null,
  checkStart = async () => null,
  every = setInterval,
  stopEvery = clearInterval,
}) {
  const socket = open("host", "");
  let left = false; // then the socket's close is no news
  let state = createRoom(id, name, map);
  if (quick) state = quickRoom(state, quick);
  let me = name;
  let error;
  let keepListed = null; // timer while listed
  let listFull = false; // the public list had no place for us. Each listing asks again.
  let nameRefused = false; // the public list takes no room of a host with our name
  const send = heldSender(socket);
  const trips = new Map(); // peer -> its page's round trip to the room, the host's being peer 0
  const meter = new PingMeter((ms) => takeTrip(0, ms));
  const pings = pingsOf(socket, meter, () => state.running);
  let game = null; // the running one, for who comes to watch it: {battle, names}
  const list = () => keepListed && send({ ...listingOf(state, me), ...watchListing(state) });
  const sendState = () => send({ type: "state", room: state });
  const share = () => {
    sendState();
    list();
  };
  const setListed = (on) => {
    if (on === !!keepListed) return;
    if (keepListed) stopEvery(keepListed);
    listFull = false;
    nameRefused = false;
    keepListed = on ? every(list, LISTING_MS) : null;
    if (!on) return send({ type: "unlist" });
    list();
    checkListedName();
  };
  // The list says nothing of a name it refuses. A quick match shows no name to change, so its
  // host takes another one, as a friend refused by a room does.
  const checkListedName = async () => {
    const asked = me;
    if (!(await checkName(asked)) || !keepListed || me !== asked) return;
    if (quick) return takeName(otherName());
    nameRefused = true;
    onChange();
  };
  const takeName = (next) => {
    const after = renamed(state, 0, next);
    if (after === state) throw new Error("That name is someone else's in the room.");
    me = next;
    nameRefused = false;
    update(after);
  };
  // A quick match's room is for one game, so nobody else is sent to it afterwards.
  const gameOver = () => {
    if (quick) setListed(false);
  };
  const update = (next) => {
    state = withPings(withFittingMap(state, quickSeats(next)), trips);
    share();
    onChange();
  };
  // The public list shows no such ping, so it is not told.
  const takeTrip = (peer, ms) => {
    if (!isPing(ms) || !state.members.some((m) => m.peer === peer)) return;
    trips.set(peer, ms);
    const next = withPings(state, trips);
    if (next === state) return;
    state = next;
    sendState();
  };
  const takeListing = (full) => {
    if (!keepListed || full === listFull) return;
    listFull = full;
    onChange();
  };
  const friendGone = (peer) => {
    trips.delete(peer); // the number may be the next friend's
    update(friendLeft(state, peer));
  };

  const letWatch = (peer) => {
    const entry = watcherIn(state, peer, game?.names);
    if (!entry) return;
    game.names.push(entry.name);
    const script = clientScript({ name: entry.name, password: newSecret() });
    send({ type: "start", to: peer, script, battle: game.battle, watchAs: entry.shown });
    update(entry.state);
  };

  const takeFromRoom = (message) => {
    if (message.type === "joined") update(friendJoined(state, message.peer, message.name));
    else if (message.type === "left") friendGone(message.peer);
    else if (message.type === "listing") takeListing(message.full === true);
  };
  const takeFromFriend = (message) => {
    if (message.type === "ping") takeTrip(message.from, message.ms);
    else if (message.type === "name") renameFriend(message);
    else if (message.type === "watch") letWatch(message.from);
    else if (message.type === "unwatch") update(watcherOut(state, message.from));
    else update(friendAsked(state, message.from, message));
  };
  // The room marks every friend's message with `from`, so a friend cannot say that another left.
  socket.onmessage = (event) => {
    if (pings.pong(event.data)) return;
    const message = parsed(event.data);
    if (!message) return;
    if (message.from === undefined) takeFromRoom(message);
    else takeFromFriend(message);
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
    listFull: () => listFull,
    nameRefused: () => nameRefused,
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
      takeName(next);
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
      const refusal = await checkStart();
      if (refusal) throw new Error(refusal);
      if (state.running) return; // pressed twice
      const plan = startPlan(state, () => newSecret());
      game = { battle: plan.battle, names: [me, ...plan.friends.map((f) => f.name)] };
      update(startedGame(state));
      for (const friend of plan.friends)
        send({ type: "start", to: friend.peer, script: friend.script, battle: plan.battle });
      onStart({ setup: plan.setup });
    },
    // the countdown of a quick match, for the friends' pages
    setStarting: (starting) => update({ ...state, starting }),
    setWatch: (watch) => update({ ...state, watch }),
    // the game's first frame has passed
    gameBegun: () => update(begunGame(state)),
    gameOver,
    ended: () => {
      gameOver();
      update(endedGame(state));
    },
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
  onChange = () => {},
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
  let started = false; // one that joins during a game waits, or watches it
  let watched = 0; // the number of the game we watch
  const send = (message) => socket.send(JSON.stringify(message));
  const meter = new PingMeter((ms) => send({ type: "ping", ms }));
  const ourselves = () => state.members?.find((m) => m.peer === peer);
  const take = (message) => {
    if (message?.type === "welcome" && peer === null)
      ({ token, peer } = message); // the room's own comes first, a later one is the host's
    else if (message?.type === "state") {
      state = message.room;
      me = ourselves()?.name ?? me;
      onChange();
    } else if (message?.type === "start") {
      started = true;
      const { script, battle, watchAs } = message;
      if (watchAs) watched = state.games;
      onStart({ script, battle, token, watchAs });
    }
  };
  const join = (as) => {
    socket = open("player", `?name=${encodeURIComponent(as)}`);
    pings?.stop();
    pings = pingsOf(socket, meter, () => started && state?.running);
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
      state
        ? {
            ...viewOf(state, me, { owner: false, ais: [], since, link }),
            ...watchOffer(state, ourselves()),
          }
        : undefined,
    // of the game we watch
    state: async () => watchedState(state, watched),
    leaveGame: async () => send({ type: "unwatch" }),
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
    change: async (request) => {
      if (request.kind === "watch") return send({ type: "watch" });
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

// Only a Worker with rooms checks names. A plain request to a room's own path would tell too, but
// its 426 is an error in the console on every visit.
export async function roomsOffered(href, fetcher = fetch) {
  const url = new URL(NAME_PATH, href);
  url.searchParams.set("name", "Player");
  try {
    const answer = await fetcher(url, { cache: "no-store" });
    return answer.ok && (await answer.json()).ok === true;
  } catch {
    return false;
  }
}
