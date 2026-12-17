// The game's chat read from the engine's log, for the page's own chat. Recoil logs
// (engine CGame::HandleChatMsg) "<Name> text" from a player, "[Name] text" from a spectator and
// "> text" from the server, with "Allies: ", "Spectators: " or "Private: " before the text.

// Colour codes (an escape, then "[90m") and the prefix "[t=00:01:02.345][f=0000123] ".
const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const LOG_PREFIX = /^\[t=[^\]]*\](?:\[f=[^\]]*\])?\s*/;
const SENDER = /^(?:<([^>]{1,40})> |\[([^\]]{1,40})\] |> )/;
const AUDIENCES = { "Allies: ": "allies", "Spectators: ": "spectators", "Private: ": "private" };

/** The engine's own log sections look like "[Name]": only a known spectator's line is chat. */
export function chatLineOf(logLine, spectators = new Set()) {
  const line = logLine.replace(COLOURS, "").replace(LOG_PREFIX, "");
  const sender = SENDER.exec(line);
  if (!sender) return null;
  const [, player, spectator] = sender;
  if (spectator && !spectators.has(spectator.replace(/ \(replay\)$/, ""))) return null;
  const name = (player ?? spectator ?? "").replace(/ \(replay\)$/, "");
  const rest = line.slice(sender[0].length);
  const said = Object.keys(AUDIENCES).find((prefix) => rest.startsWith(prefix));
  const text = said ? rest.slice(said.length) : rest;
  if (!text.trim()) return null;
  return {
    from: player || spectator ? name : null,
    role: player ? "player" : spectator ? "spectator" : "server",
    audience: said ? AUDIENCES[said] : "all",
    text,
  };
}

const LOG_FRAME = /\[f=(-?\d+)\]/;

/** In the shape of a replay's chat line (ui/chat-model.mjs). */
export function liveChatLine(logLine, spectators = new Set(), frameNow = 0) {
  const message = chatLineOf(logLine, spectators);
  if (!message || message.from === null) return null;
  const logged = Number(LOG_FRAME.exec(logLine.replace(COLOURS, ""))?.[1]);
  const frame = logged > 0 ? logged : frameNow;
  return { frame, from: message.from, to: message.audience, text: message.text };
}

// (engine CGame::SendNetChat)
const SAY_PREFIX = { all: "", allies: "a:", spectators: "s:" };

export function sayLine(text, audience = "all") {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return `say ${SAY_PREFIX[audience] ?? ""}${oneLine}`;
}

const PLAYER_BLOCK = /\[player\d+\]\s*\{([^}]*)\}/gi;
const field = (block, name) =>
  new RegExp(`\\b${name}\\s*=\\s*([^;]*);`, "i").exec(block)?.[1].trim();

/** Only a host's start script lists the players; the engine's player table adds late joiners, and
 * `self` is known before the table is read. */
export function spectatorNames(script = "", players = [], self = null) {
  const names = spectatorsOf(script);
  for (const player of players ?? []) if (player.spectator && player.name) names.add(player.name);
  if (self) names.add(self);
  return names;
}

export function spectatorsOf(script = "") {
  const names = [...script.matchAll(PLAYER_BLOCK)]
    .map(([, block]) => block)
    .filter((block) => field(block, "spectator") === "1")
    .map((block) => field(block, "name"))
    .filter(Boolean);
  return new Set(names);
}
