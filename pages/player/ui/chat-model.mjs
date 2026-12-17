// Chat captions, the chat view's list and the playback bar's chat marks.
// Lines come from stats.json: {frame, from, to, text}.

import { allyTeamName } from "./team-name.mjs";

export const CHAT_SECONDS = 6;

export function visibleChat(
  lines,
  frame,
  { seconds = CHAT_SECONDS, max = 2, perSecond = 30 } = {},
) {
  const from = frame - seconds * perSecond;
  return lines.filter((l) => l.frame <= frame && l.frame > from).slice(-max);
}

// `started` (stats.json's teams) finds a player who has resigned since: the live table then
// lists them as a spectator.
export function senderTeam({ teams, players }, name, started = []) {
  const player = (players ?? []).find((p) => p.name === name && !p.spectator);
  const id = player?.team ?? started.find((t) => t.name === name)?.team;
  return id === undefined ? undefined : (teams ?? []).find((t) => t.id === id);
}

// Allies are named "-> team N" as in the player overview, "-> allies" without an ally team.
export function audienceLabel(line, allyTeam = null) {
  if (line.to === "allies")
    return allyTeam === null ? "-> allies" : `-> ${allyTeamName(allyTeam).toLowerCase()}`;
  return `-> ${line.to}`;
}

export function chatLabel(line, allyTeam = null) {
  return `${line.from} ${audienceLabel(line, allyTeam)}: ${line.text}`;
}

export function typedText(text) {
  const line = text.replace(/\s+/g, " ").trim();
  return line === "" ? null : line;
}

const CHAT_LEAD_SECONDS = 3; // a tap on a line seeks this long before it

export function chatList(lines, frame, { spoilers = false, from = null, to = null, query = "" }) {
  const q = query.trim().toLowerCase();
  return lines
    .map((line, index) => ({ ...line, index }))
    .filter(
      (l) =>
        (spoilers || l.frame <= frame) &&
        (from === null || l.from === from) &&
        (to === null || l.to === to) &&
        (q === "" || l.text.toLowerCase().includes(q) || l.from.toLowerCase().includes(q)),
    );
}

export function nowIndex(list, frame) {
  let found = -1;
  for (let i = 0; i < list.length && list[i].frame <= frame; i++) found = i;
  return found;
}

export function chatSeekFrame(line, first = 0, perSecond = 30) {
  return Math.max(first, line.frame - CHAT_LEAD_SECONDS * perSecond);
}

export function chatSenders(lines) {
  return [...new Set(lines.map((l) => l.from))];
}

// Lines closer than `mergeWithin` (0..1 of the game) merge into one mark with a count.
export function chatMarks(lines, { first, last }, frame, { spoilers = false, mergeWithin = 0 }) {
  const span = Math.max(1, last - first);
  const marks = [];
  for (const l of lines) {
    if (!spoilers && l.frame > frame) continue;
    const at = Math.min(1, Math.max(0, (l.frame - first) / span));
    const previous = marks[marks.length - 1];
    if (previous && at - previous.at <= mergeWithin) previous.count++;
    else marks.push({ at, count: 1, frame: l.frame });
  }
  return marks;
}

const FIELDS = ["INPUT", "TEXTAREA", "SELECT", "BUTTON"];

// A plain Enter that no field of the page takes starts a chat line.
export function isChatEnter(e) {
  if (e.key !== "Enter" || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return false;
  return !FIELDS.includes(e.target?.tagName);
}

// A pixel of rounding allowed.
export function atEnd({ scrollTop, scrollHeight, clientHeight }) {
  return scrollHeight - scrollTop - clientHeight <= 1;
}
