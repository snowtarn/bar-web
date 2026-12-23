// A room by link's state, kept by its host. The owner's changes match those of a room on BAR's
// server (Ref: tools/bar-net room-admin.ts). The start gives the skirmish setup the host serves
// and each friend's start script.

import { arrangementOf, boundsOf, hasBoxesFor, takesTeams } from "../skirmish/map-startboxes.mjs";
import { MAPS } from "../skirmish/maps.mjs";
import { FACTIONS, FIXED_SETUP, HOST_PORT, MAX_ALLY_TEAMS } from "../skirmish/setup.mjs";
import { drawnFaction, engineAiOf, OPPONENTS } from "../skirmish/teams.mjs";
import { MAX_PING } from "./ping-meter.mjs";
import { QUICK, SEATS, SHAPE } from "./quick-match.mjs";
import { sideSizes } from "./room-model.mjs";

// Random is drawn at the start.
export const ROOM_FACTIONS = [...FACTIONS, "Random"];

export const ROOM_AIS = OPPONENTS.map((o) => o.key);

const MAX_LINES = 200;
const PLAYER_FACTION = "Armada";
const AI_FACTION = "Cortex";
// Any address works: every datagram goes through the room's socket.
const HOST_IP = "10.0.0.1";

// Kept to what a start script's line can carry. Ref: bar-infra names.mjs, which also refuses bad
// words. No spaces: the engine joins its own name's words with "_" but not the script's players'
// names, so a spaced name finds no player and watches. (engine: ClientSetup::SanityCheck)
export const MAX_NAME = 24; // characters
const UNSAFE = /[;={}[\]\\\p{C}]/u;

export function nameProblem(name) {
  if (typeof name !== "string" || name.trim() === "") return "Pick a name";
  if (name.includes(" ")) return "No spaces in a name";
  if ([...name].length > MAX_NAME) return `At most ${MAX_NAME} characters`;
  if (UNSAFE.test(name)) return "No ; = { } [ ] or \\ in a name";
  return null;
}

export function randomName(random = Math.random) {
  return `Player${1000 + Math.floor(random() * 9000)}`;
}

// A quick match's room: the first two in it play, on a team each, and anyone after them watches.
// `kind`: the host's device, phone or computer.
export const quickRoom = (state, kind) => ({
  ...state,
  quick: { mode: QUICK, shape: SHAPE, kind },
});

export function quickSeats(state) {
  if (!state.quick || state.running) return state;
  const members = state.members.map((m, i) =>
    i < SEATS ? { ...m, kind: "player", ally: i } : { ...m, kind: "spectator", ready: false },
  );
  return { ...state, members };
}

// Peer 0 is the host, whose room is named after it.
export function renamed(state, peer, name) {
  if (nameProblem(name) || state.running) return state;
  const player = state.members.find((m) => m.peer === peer && m.kind === "player");
  if (!player || player.name === name) return state;
  if (state.members.some((m) => m.name === name)) return state;
  const members = state.members.map((m) => (m === player ? { ...m, name } : m));
  const next = { ...state, members, ...(peer === 0 && { title: `${name}'s room` }) };
  return said(next, "", `${player.name} is now ${name}`);
}

export const mapNamed = (name) => MAPS.find((m) => m.name === name) ?? null;

export function createRoom(id, host, map = MAPS[0].name) {
  return {
    id,
    title: `${host}'s room`,
    map: mapNamed(map) ?? MAPS[0],
    chosenMap: mapNamed(map) ?? MAPS[0], // the host's pick. Team changes may move `map` away.
    members: [
      {
        name: host,
        kind: "player",
        ally: 0,
        faction: PLAYER_FACTION,
        ready: false,
        boss: true,
        peer: 0,
      },
    ],
    lines: [],
    said: 0,
    running: false,
    watch: true, // people may watch its games (room-watch.mjs)
    games: 0, // how many it has had
  };
}

const players = (state) => state.members.filter((m) => m.kind === "player" || m.kind === "ai");

// A joining friend's team.
function emptiestAlly(state) {
  const count = (ally) => players(state).filter((m) => m.ally === ally).length;
  return count(1) < count(0) ? 1 : 0;
}

const withMembers = (state, members) => ({ ...state, members });

// Else "name_2", "name_3" and so on, cut to 24 letters. No space: the game would not start.
export function freeName(names, name) {
  if (!names.includes(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name.slice(0, MAX_NAME - 1 - String(n).length)}_${n}`;
    if (!names.includes(candidate)) return candidate;
  }
}

const namesIn = (state) => state.members.map((m) => m.name);

// The room's server does not know the host's name, so a friend may arrive with it. During a game
// a friend can only watch.
export function friendJoined(state, peer, asked) {
  if (state.members.some((m) => m.peer === peer)) return state;
  const name = freeName(namesIn(state), asked);
  const ally = emptiestAlly(state);
  const kind = state.running ? "spectator" : "player";
  const friend = { name, kind, ally, faction: PLAYER_FACTION, ready: false, peer };
  return said(withMembers(state, [...state.members, friend]), "", `${name} joined`);
}

export function friendLeft(state, peer) {
  const friend = state.members.find((m) => m.peer === peer);
  if (!friend) return state;
  const rest = state.members.filter((m) => m !== friend);
  return said(withMembers(state, rest), "", `${friend.name} left`);
}

// `trips`: each peer's round trip to the room. A friend's ping is the lag to the host's game, whose
// traffic goes through the room: its own round trip and the host's. The host plays without lag.
export function withPings(state, trips) {
  if (state.running || !trips.has(0)) return state;
  const members = state.members.map((m) => {
    if (!m.peer || !trips.has(m.peer)) return m;
    const ping = Math.min(MAX_PING, trips.get(m.peer) + trips.get(0));
    return ping === m.ping ? m : { ...m, ping };
  });
  const same = members.every((m, i) => m === state.members[i]);
  return same ? state : withMembers(state, members);
}

// When the teams changed, moves the room to a map they fit and says so in the chat. A map the
// host just picked stays.
export function withFittingMap(before, next, { strict = false } = {}) {
  if (next.running || next.map !== before.map) return next;
  const sizes = sideSizes(next);
  if (String(sideSizes(before)) === String(sizes)) return next;
  const map = fittingMap(next, sizes, strict);
  if (map === next.map) return next;
  const text =
    map === next.chosenMap
      ? `Map back to ${map.label}`
      : `Map changed to ${map.label} for these teams`;
  return said({ ...next, map }, "", text);
}

// Prefers the host's pick while it has boxes for that many teams, uneven or crowded teams being
// fine. `strict` asks for a map made for these sizes, as presets do.
function fittingMap(state, sizes, strict) {
  const boxes = (map) => sizes.length < 2 || hasBoxesFor(map.name, sizes.length);
  const madeFor = (map) => sizes.length < 2 || takesTeams(map.name, sizes);
  const suits = strict ? madeFor : boxes;
  const own = state.chosenMap;
  if (own && suits(own)) return own;
  if (suits(state.map)) return state.map;
  return MAPS.find(madeFor) ?? MAPS.find(boxes) ?? state.map;
}

// `user` is empty for the room's own notes.
export function said(state, user, text) {
  const line = { n: state.said + 1, user, text: String(text).slice(0, 300), ex: user === "" };
  return { ...state, lines: [...state.lines, line].slice(-MAX_LINES), said: line.n };
}

const validAlly = (ally) => Number.isInteger(ally) && ally >= 0 && ally < MAX_ALLY_TEAMS;

// `files`: download percent of the room's game.
export function statusOf(state, name, { player, ready, ally, faction, files }) {
  const members = state.members.map((m) => {
    if (m.name !== name || m.kind === "ai") return m;
    const kind = player === undefined ? m.kind : player ? "player" : "spectator";
    return {
      ...m,
      kind,
      ready: kind === "player" && (ready ?? m.ready),
      ally: validAlly(ally) ? ally : m.ally,
      faction: ROOM_FACTIONS.includes(faction) ? faction : (m.faction ?? PLAYER_FACTION),
      ...filesOf(files, m),
    };
  });
  return withMembers(state, members);
}

// Load percent for the others' loading screens (ui/load-room.mjs).
export function loadingOf(state, name, share) {
  if (!state.running || !Number.isFinite(share)) return state;
  const loading = Math.max(0, Math.min(100, Math.floor(share)));
  const members = state.members.map((m) =>
    m.name === name && m.kind === "player" ? { ...m, loading } : m,
  );
  return { ...state, members };
}

export function startedGame(state) {
  const members = state.members.map((m) => (m.kind === "player" ? { ...m, loading: 0 } : m));
  const games = state.games + 1;
  return { ...state, members, starting: false, running: true, begun: false, entries: 0, games };
}

function filesOf(files, member) {
  if (!Number.isFinite(files)) return member.files === undefined ? {} : { files: member.files };
  return { files: Math.max(0, Math.min(100, Math.floor(files))) };
}

export function friendAsked(state, peer, message) {
  const friend = state.members.find((m) => m.peer === peer);
  if (!friend) return state;
  // chat goes on during a game: a friend who quit talks to those still playing
  if (message.type === "say" && typeof message.text === "string")
    return said(state, friend.name, message.text);
  if (message.type === "loading") return loadingOf(state, friend.name, message.share);
  if (state.running) return state;
  if (message.type === "status") return statusOf(state, friend.name, message);
  if (message.type === "name" && typeof message.name === "string")
    return renamed(state, peer, message.name);
  return state;
}

function aiChoice({ ai, faction }, ais) {
  const opponent = ai === undefined ? null : opponentOf(ai, ais);
  if (faction !== undefined && !ROOM_FACTIONS.includes(faction))
    throw new Error(`no faction ${faction}`);
  return {
    ...(opponent ? { ai: opponent.ai, opponent: opponent.key } : {}),
    ...(faction ? { faction } : {}),
  };
}

function opponentOf(key, ais) {
  const opponent = OPPONENTS.find((o) => o.key === key);
  if (!opponent || !ais.includes(key)) throw new Error(`no AI ${key} here`);
  return opponent;
}

function aiName(state, ai) {
  for (let n = 1; ; n++) if (!state.members.some((m) => m.name === `${ai}${n}`)) return `${ai}${n}`;
}

function moved(state, name, ally, kind) {
  if (!validAlly(ally)) throw new Error(`no team ${ally + 1}`);
  const member = state.members.find((m) => m.name === name && m.kind === kind);
  if (!member) throw new Error(`no ${kind === "ai" ? "AI" : "player"} named ${name} in the room`);
  return withMembers(
    state,
    state.members.map((m) => (m === member ? { ...m, ally, ready: false } : m)),
  );
}

function playing(state, name, ally) {
  const watcher = state.members.find((m) => m.name === name && m.kind === "spectator");
  if (!watcher) return moved(state, name, ally, "player");
  if (!validAlly(ally)) throw new Error(`no team ${ally + 1}`);
  return statusOf(state, name, { player: true, ally });
}

// The requests of room-admin.ts.
export function ownerChanged(state, request, ais) {
  switch (request.kind) {
    case "add-ai": {
      const opponent = opponentOf(request.ai, ais);
      if (!validAlly(request.ally)) throw new Error(`no team ${request.ally + 1}`);
      const ai = {
        name: aiName(state, opponent.ai),
        kind: "ai",
        ai: opponent.ai,
        opponent: opponent.key,
        ally: request.ally,
        faction: AI_FACTION,
      };
      return withMembers(state, [...state.members, ai]);
    }
    case "set-ai": {
      const old = state.members.find((m) => m.kind === "ai" && m.name === request.name);
      if (!old) throw new Error(`no AI named ${request.name}`);
      const ai = { ...old, ...aiChoice(request, ais) };
      return withMembers(
        state,
        state.members.map((m) => (m === old ? ai : m)),
      );
    }
    case "remove-ai": {
      const rest = state.members.filter((m) => !(m.kind === "ai" && m.name === request.name));
      if (rest.length === state.members.length) throw new Error(`no AI named ${request.name}`);
      return withMembers(state, rest);
    }
    case "move-ai":
      return moved(state, request.name, request.ally, "ai");
    case "move-player":
      return playing(state, request.name, request.ally);
    case "spectate": {
      const player = state.members.find((m) => m.name === request.name && m.kind === "player");
      if (!player) throw new Error(`no player named ${request.name} in the room`);
      return statusOf(state, player.name, { player: false });
    }
    case "map": {
      const map = mapNamed(request.map);
      if (!map) throw new Error(`no map ${request.map} here`);
      return { ...state, map, chosenMap: map };
    }
    default:
      throw new Error(`not a change of a room: ${request.kind}`);
  }
}

// In the lobby's 0 to 200 units.
function rectsOf(state) {
  const allies = new Set(players(state).map((m) => m.ally));
  const count = Math.max(2, Math.max(...allies, 1) + 1);
  const arrangement = arrangementOf(state.map.name, count);
  if (!arrangement) return [];
  return arrangement.boxes.map((box, ally) => {
    const [left, top, right, bottom] = boundsOf(box);
    return { ally, left, top, right, bottom };
  });
}

// Ref: bar-infra room-list.mjs. AIs are not counted.
export function listingOf(state, me) {
  const players = state.members.filter((m) => m.kind !== "ai").length;
  const room = { host: me, map: state.map.name, players, playing: state.running };
  return { type: "list", ...room, ...state.quick };
}

// The same fields as a room on BAR's server (lobby-client.mjs room()).
export function viewOf(state, me, { owner, ais, error, since = 0, link }) {
  return {
    battle: state.id,
    title: state.title,
    map: state.map.name,
    me,
    running: state.running,
    ...(state.starting ? { starting: true } : {}),
    ...(state.over ? { over: true } : {}),
    locked: false,
    members: state.members.map(({ peer: _, ai: __, ...m }) => ({ team: 0, ...m })),
    rects: rectsOf(state),
    settings: {},
    vote: null,
    lastVote: null,
    lines: state.lines.filter((line) => line.n > since),
    said: state.said,
    owner,
    ais,
    factions: ROOM_FACTIONS,
    ...(link ? { link } : {}),
    ...(error ? { error } : {}),
  };
}

// Renumbers ally teams from 0 without gaps, in order of appearance. The host comes first, and
// the setup puts it on ally team 0.
export function allyNumbers(members) {
  const numbers = new Map();
  for (const m of members)
    if ((m.kind === "player" || m.kind === "ai") && !numbers.has(m.ally))
      numbers.set(m.ally, numbers.size);
  return numbers;
}

export function startProblem(state) {
  const host = state.members.find((m) => m.peer === 0);
  if (host?.kind !== "player") return "You host the game. Press Play to be in it.";
  if (allyNumbers(state.members).size < 2)
    return "A game needs two teams. Add an AI, or wait for a friend.";
  return null;
}

// `random()` draws Random factions.
export function startPlan(state, password, random = Math.random) {
  const factionOf = (member, otherwise = PLAYER_FACTION) =>
    drawnFaction(member?.faction ?? otherwise, random);
  const problem = startProblem(state);
  if (problem) throw new Error(problem);
  const numbers = allyNumbers(state.members);
  const host = state.members.find((m) => m.peer === 0);
  const friends = state.members
    .filter((m) => m.kind === "player" && m.peer !== 0)
    .map((m) => ({ peer: m.peer, name: m.name, password: password() }));
  const allyOf = (name) => numbers.get(state.members.find((m) => m.name === name).ally);
  const setup = {
    game: FIXED_SETUP.game,
    map: { name: state.map.name, fileName: state.map.fileName },
    faction: factionOf(host),
    ais: state.members
      .filter((m) => m.kind === "ai")
      .map((m) => ({
        ...engineAiOf(m.opponent),
        faction: factionOf(m, AI_FACTION),
        allyTeam: numbers.get(m.ally),
      })),
    friends: friends.map((f) => ({
      name: f.name,
      password: f.password,
      faction: factionOf(state.members.find((m) => m.peer === f.peer)),
      allyTeam: allyOf(f.name),
    })),
    startDelay: 0,
    playerName: host.name,
  };
  return {
    setup,
    friends: friends.map((f) => ({ ...f, script: clientScript(f) })),
    // a friend's page draws the start boxes for that many teams
    battle: { game: setup.game, map: setup.map.name, allyTeams: numbers.size },
  };
}

// The game server is reached through the room's socket.
export function clientScript({ name, password }) {
  return `[game]
{
\thostip=${HOST_IP};
\thostport=${HOST_PORT};
\tishost=0;
\tmyplayername=${name};
\tmypasswd=${password};
}
`;
}
