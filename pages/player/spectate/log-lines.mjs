// The engine's log lines as the pages read them and as the usage statistics may have them.

import { CAPS } from "../../usage/error-detail.mjs";
import { chatLineOf } from "../ui/engine-chat.mjs";
import { framedLobby } from "./handover.mjs";

// strips terminal colour codes, ESC [ n m
export const withoutColours = (line) =>
  line.replaceAll(`${String.fromCharCode(27)}[`, "[").replace(/\[\d+m/g, "");

/** Who may be named in a game's log: us, the lobby's room and the engine's players. */
export function namesInGame({ self, viewer, lobby = framedLobby() }) {
  const members = lobby?.room()?.members ?? [];
  const players = viewer?.players?.() ?? [];
  return [self, ...[...members, ...players].map(({ name }) => name)].filter(Boolean);
}

const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

// Longest first, so that no name is cut by another inside it.
function withoutNames(text, names) {
  const known = names.filter(Boolean).sort((a, b) => b.length - a.length);
  if (known.length === 0) return text;
  const anyName = new RegExp(`(?<!\\w)(?:${known.map(escaped).join("|")})(?!\\w)`, "g");
  return text.replace(anyName, "(player)");
}

const ADDRESS = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

/** The log's last lines for the usage statistics: no chat, none of `names`, no network address. */
export function logWithoutPeople(lines, names) {
  const people = new Set(names);
  return lines
    .filter((line) => chatLineOf(line, people) === null)
    .map(withoutColours)
    .slice(-CAPS.logLines)
    .map((line) => withoutNames(line, names).replace(ADDRESS, "(address)"));
}
