// What the room view shows, worked out from the lobby's room without any DOM.

import { capacityText, hasBoxesFor } from "../skirmish/map-startboxes.mjs";
import { mapLabel } from "../skirmish/maps.mjs";
import { OPPONENTS } from "../skirmish/teams.mjs";

// A BAR lobby room's ally teams, more than the engine games the page starts itself (setup.mjs).
export const MAX_TEAMS = 16;

const bySkill = (a, b) =>
  (b.skill?.value ?? -1) - (a.skill?.value ?? -1) || a.name.localeCompare(b.name);

const count = (value) => Math.max(0, Math.min(MAX_TEAMS, Number(value) || 0));

// At least two teams, and as many as anyone plays in, the autohost's nbTeams, or the map's start
// boxes. Our own room gets one spare team to put AIs in.
export function teamsOf(room) {
  const playing = room.members.filter((m) => m.kind === "player" || m.kind === "ai");
  const highest = Math.max(-1, ...playing.map((m) => m.ally ?? 0));
  const spare = room.owner ? highest + 2 : 0;
  const wanted = Math.max(
    highest + 1,
    count(room.settings?.nbTeams),
    room.rects?.length ?? 0,
    2,
    spare,
  );
  const teams = Array.from({ length: Math.min(wanted, MAX_TEAMS) }, (_, ally) => ({
    ally,
    members: playing.filter((m) => (m.ally ?? 0) === ally).sort(bySkill),
  }));
  const spectators = room.members.filter((m) => m.kind === "spectator");
  return {
    teams,
    spectators: spectators.sort((a, b) => a.name.localeCompare(b.name)),
    host: room.members.find((m) => m.kind === "host"),
  };
}

export const teamSize = (room) => Number(room.settings?.teamSize) || null;

export const mine = (room) => room.members.find((m) => m.name === room.me);

// Browsers without flag emoji show the letters.
export function flagOf(code) {
  if (!/^[A-Za-z]{2}$/.test(code ?? "") || code === "??") return "";
  return [...code.toUpperCase()]
    .map((c) => String.fromCodePoint(0x1f1a5 + c.charCodeAt(0)))
    .join("");
}

// A rating that is out of date, or only a rank, is marked with ~.
export function skillText(skill) {
  if (!skill) return "";
  const text = Number.isInteger(skill.value) ? String(skill.value) : skill.value.toFixed(1);
  return skill.origin === "rating" ? text : `~${text}`;
}

const VOTE_TITLES = [
  [/^forcestart$/, () => "Force the game to start"],
  [/^start$/, () => "Start the game"],
  [/^set map (.+)$/, (m) => `Change the map to ${m[1]}`],
  [/^resign (\S+) (\S+)$/, (m) => `Resign ${m[1]}'s ${m[2].toLowerCase()}`],
  [/^kick (.+)$/, (m) => `Kick ${m[1]}`],
  [/^boss (.+)$/, (m) => `Make ${m[1]} the boss`],
  [/^balance$/, () => "Balance the teams"],
  [/^bset (\S+) (.+)$/i, (m) => `Set ${m[1]} to ${m[2]}`],
];

export function voteTitle(command) {
  for (const [pattern, words] of VOTE_TITLES) {
    const match = pattern.exec(command);
    if (match) return words(match);
  }
  return command.charAt(0).toUpperCase() + command.slice(1);
}

// `now` in ms. The seconds left count down from when the vote's line came.
export function voteSummary(vote, now) {
  const elapsed = (now - vote.readAt) / 1000;
  const seconds =
    vote.secondsLeft === undefined ? null : Math.max(0, Math.round(vote.secondsLeft - elapsed));
  return {
    title: voteTitle(vote.command),
    caller: vote.caller,
    yes: vote.yes,
    no: vote.no,
    yesNeeded: vote.yesNeeded ?? null,
    noNeeded: vote.noNeeded ?? null,
    seconds,
    mine: vote.mine ?? null,
  };
}

export function voteResultText(last) {
  const what = last.command ? voteTitle(last.command) : "The vote";
  return `${what}: ${last.result}`;
}

const teamsWithPlayers = (room) =>
  new Set(room.members.filter((m) => m.kind === "player").map((m) => m.ally ?? 0)).size;

// The autohost starts a game by a vote of its players ("!cv start"), so Start only calls one.
// `progress`: the content step's words while files are fetched.
export function startAdvice(room, progress) {
  const me = mine(room);
  const blocked = (reason, label = "Start") => ({ label, enabled: false, reason });
  if (room.watchable)
    return { label: "Watch the game", enabled: true, reason: "The game is running.", watch: true };
  if (room.rejoinable)
    return {
      label: "Back into the game",
      enabled: true,
      reason: "The game is running.",
      watch: true,
    };
  if (room.watchFull)
    return blocked(
      "The game is running, and no more people can watch it. You can join the next one.",
    );
  if (room.over) return blocked("This match is over.");
  if (room.running && room.link)
    return blocked("The game is running. You can join the next one from this room.");
  if (room.running) return blocked("The game is running. Joining it now.", "Join game");
  if (room.starting) return blocked("The game starts in a moment.");
  if (progress) return blocked(`Waiting for the files: ${progress}`);
  if (room.vote) return blocked("A vote is running. Vote first.");
  if (room.owner) return ownerStart(room, me, blocked);
  if (room.link) return blocked(friendAdvice(me));
  if (me?.kind !== "player") return blocked("Press Play to join as a player and start the game.");
  const players = room.members.filter((m) => m.kind === "player").length;
  if (players === 0) return blocked("No player is in the room.");
  const boxes = room.rects?.length ?? 0;
  const teams = teamsWithPlayers(room);
  if (boxes > 0 && teams > boxes)
    return blocked(`The map has start boxes for ${boxes} teams, but ${teams} teams have players.`);
  return { label: "Start", enabled: true, reason: "Calls a vote of the room's players to start." };
}

// Start does not wait for Ready in a room by link: it only tells the host.
function friendAdvice(me) {
  if (me?.kind !== "player") return "The host starts the game. Pick a team to play in it.";
  if (me.ready) return "You are ready. The host starts the game.";
  return "Press Ready to tell the host you can play. The host starts the game.";
}

// The autohost starts only when a player asks. It refuses a spectator, even the room's owner.
function ownerStart(room, me, blocked) {
  if (!room.link && me?.kind !== "player")
    return blocked("Press Play to join as a player and start the game.");
  const sides = new Set(
    room.members.filter((m) => m.kind === "player" || m.kind === "ai").map((m) => m.ally ?? 0),
  );
  if (sides.size < 2)
    return blocked(
      room.solo
        ? "A game needs two teams. Add an AI."
        : "A game needs two teams. Add an AI, or wait for a friend.",
    );
  const sizes = sideSizes(room);
  if ((room.link || room.solo) && !hasBoxesFor(room.map, sizes.length))
    return blocked(`${mapLabel(room.map)} takes ${capacityText(room.map)}.`);
  return { label: "Start", enabled: true, reason: startReason(room) };
}

// In team order. A room by link's skirmish renumbers the teams without gaps at the start.
export function sideSizes(room) {
  const sizes = new Map();
  for (const m of room.members)
    if (m.kind === "player" || m.kind === "ai")
      sizes.set(m.ally ?? 0, (sizes.get(m.ally ?? 0) ?? 0) + 1);
  return [...sizes.keys()].sort((a, b) => a - b).map((ally) => sizes.get(ally));
}

// Opponent keys show their difficulty, BAR lobby kinds show these names.
const AI_LABELS = { BARb: "BARbarian AI" };
export const aiLabel = (ai) => OPPONENTS.find((o) => o.key === ai)?.label ?? AI_LABELS[ai] ?? ai;

export function shareText(room) {
  if (room.link) return `Friends join with this link: ${room.link}`;
  if (!room.owner) return null;
  if (!room.password) return `Anyone may join room "${room.title}" in BAR or in the Lobby here.`;
  return `Friends join room "${room.title}" with password ${room.password}, in BAR or in the Lobby here.`;
}

export function moveChoices(room, member) {
  return teamsOf(room)
    .teams.map((t) => t.ally)
    .filter((ally) => ally !== (member.ally ?? 0));
}

export function memberStatus(member) {
  if (member.kind === "ai") return { text: member.opponent ? "" : "AI" }; // facts name an opponent

  if (member.watching) return { text: "watching" };
  if (member.inGame) return { text: "in game" };
  if (member.away) return { text: "away" };
  if (isDownloading(member)) return { ring: Math.max(0, Math.floor(member.files)) };
  if (member.kind === "player") return member.ready ? { dot: true } : { text: "not ready" };
  return { text: "" };
}

// Play's room of one has no one to wait for, and a room by link's host starts rather than readies.
export function shownStatus(room, member) {
  if (room.solo) return { text: "" };
  const status = memberStatus(member);
  return room.link && member.boss && status.text === "not ready" ? { text: "" } : status;
}

export function memberActions(room, member) {
  const ours = room.owner && !room.running && member.name !== room.me;
  if (!ours) return [];
  if (member.kind === "spectator") return room.link ? watcherMoves(room, member) : [];
  const kind = member.kind === "ai" ? "move-ai" : "move-player";
  const moves = moveChoices(room, member).map((ally) => ({
    label: `Move to Team ${ally + 1}`,
    request: { kind, name: member.name, ally },
  }));
  if (member.kind === "ai")
    return [
      ...moves,
      ...difficulties(room, member),
      ...aiFactions(room, member),
      { label: "Remove", request: { kind: "remove-ai", name: member.name } },
    ];
  return [...moves, { label: "Make a watcher", request: { kind: "spectate", name: member.name } }];
}

// The view is redrawn when this changes. A ping is left out, as a redraw closes an open menu.
// Ownership counts: a room is ours only once claimed, after it first shows.
export const viewKey = (room, progress) =>
  JSON.stringify([
    room.members.map(({ ping: _, ...m }) => m),
    room.rects,
    room.settings,
    room.running,
    room.watchable,
    room.watchFull,
    room.over,
    room.rejoinable,
    room.starting,
    room.locked,
    room.vote?.command,
    room.owner,
    room.password,
    room.map,
    room.factions,
    progress,
  ]);

function difficulties(room, member) {
  if (!member.opponent) return [];
  return (room.ais ?? []).map((key) => ({
    label: aiLabel(key),
    group: "Difficulty",
    checked: key === member.opponent,
    request: { kind: "set-ai", name: member.name, ai: key },
  }));
}

function aiFactions(room, member) {
  if (!member.opponent) return [];
  return (room.factions ?? []).map((faction) => ({
    label: faction,
    group: "Faction",
    checked: faction === member.faction,
    request: { kind: "set-ai", name: member.name, faction },
  }));
}

// Rooms by link only: SPADS can make players watchers but not the reverse.
function watcherMoves(room, member) {
  return teamsOf(room).teams.map(({ ally }) => ({
    label: `Move to Team ${ally + 1}`,
    request: { kind: "move-player", name: member.name, ally },
  }));
}

const isDownloading = (m) => Number.isFinite(m.files) && m.files < 100;

// The other players a room by link's host may want to wait for.
function waitedFor(room) {
  const others = room.members.filter((m) => m.kind === "player" && !m.boss && m.name !== room.me);
  return {
    downloading: others.filter(isDownloading).map((m) => m.name),
    unready: others.filter((m) => !isDownloading(m) && !m.ready).map((m) => m.name),
  };
}

// "Amy", "Amy and Bo", "Amy, Bo and Cy".
function namesOf(names) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const haveOf = (names, one, more) => `${namesOf(names)} ${names.length === 1 ? one : more}`;

function waitingText(room) {
  const { downloading, unready } = waitedFor(room);
  const parts = [
    ...(downloading.length > 0 ? [`${haveOf(downloading, "is", "are")} still downloading.`] : []),
    ...(unready.length > 0 ? [`${haveOf(unready, "has", "have")} not pressed Ready.`] : []),
  ];
  if (parts.length === 0) return null;
  const waits = downloading.length > 0 ? ["The game waits for the download."] : [];
  return [...parts, "You can start anyway.", ...waits].join(" ");
}

function startReason(room) {
  if (room.solo) return "Starts the game here, in your browser.";
  if (room.link)
    return (
      waitingText(room) ?? "Starts the game here, in your browser. Your friends' games join it."
    );
  return "Loads the game here, then the BAR server starts it for everyone in the room.";
}
