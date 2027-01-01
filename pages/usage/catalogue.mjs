// The usage events: the one definition of what pages may send (docs/telemetry.md is made from
// it). No field holds text the viewer wrote. An error's details are the program's own text.
//
// Field types:
//   "int", "number"   a number; a type with a "?" after it (such as "int?") may be left out (a numeric string from a control's attribute is read)
//   "bool"            true or false ("1"/"0", "true"/"false" from an attribute)
//   "word"            a short lower-case word (a name from the page's own code)
//   "replay"          a replay's public id (32 hex digits)
//   "class"           a class's or function's name (an error's: TypeError)
//   "sig"             an error's signature (8 hex digits, or "other")
//   "path"            a short path or address, one line (at most 120 characters)
//   "text"            an error's message or causes (at most 1 kB, one line)
//   "stack", "log"    an error's stack frames, an engine's last log lines (4 kB, 2 kB; lines)
//   [a, b, ...]       one of the listed words

import { isReplayId } from "../shared/replay-id.mjs";
import { ORIENTATIONS, WIDTHS } from "./viewport.mjs";

const PANELS = [
  "menu",
  "minimap",
  "players",
  "unit",
  "chat",
  "events",
  "info",
  "connection",
  "advanced",
  "feedback",
  "filters",
  "share",
  "submit",
];
const SETTINGS = [
  "spoilers",
  "rotate",
  "orders",
  "cursors",
  "cursor_names",
  "team_colours",
  "keep_bar",
  "resource_bars",
  "frame_rate",
  "overlay",
  "renderer",
  "quality",
  "resolution",
  "specular",
  "voices",
  "sound_rate",
  "icon_size",
];
const FILTERS = ["tag", "size", "length", "since", "engine", "clear"];

export const MEASURED = {
  start: {
    when: "the page is ready and usage statistics are on: the viewport's orientation by its aspect, and its width's class (compact below 600 CSS pixels, medium below 840, expanded)",
    fields: { orientation: ORIENTATIONS, width: WIDTHS },
  },
  turn: {
    when: "the viewport turned between portrait and landscape (a phone rotated, a window resized across square): the new orientation, its width's class, and whether the page was still loading",
    fields: { to: ORIENTATIONS, width: WIDTHS, state: ["loading", "shown"] },
  },
  load_stalled: {
    when: "an engine page's load had no news for a minute (no new step, byte, engine line or frame) and said so, though it goes on: the load's step and seconds since it began; once per load",
    fields: { step: "word", seconds: "int" },
  },
  entry: {
    when: "the page opened: the browser's navigation (navigate, reload: also the browser's own after it discarded the tab, back_forward) and where from (none, external, or this site's first path word), and the browser's major version (nothing else of its user agent is sent)",
    fields: {
      nav: ["navigate", "reload", "back_forward", "prerender"],
      from: "word",
      browser_major: "int?",
    },
  },
  old_browser: {
    when: "the page told a browser older than the site needs so (its major version; the only event of such a visit, sent at once: the sender may not run there)",
    fields: { browser_major: "int?" },
  },
  page_kind: {
    when: "the engine pages (one name in the statistics) say which they are: a local skirmish, a game in a room by link (room: the room's tag, the same for everyone in it), a game on BAR's server, an engine replay, a battle watched live, the BAR online page",
    fields: {
      kind: ["skirmish", "room_game", "online_game", "replay", "live", "online"],
      room: "word?",
    },
  },
  open: { when: "a replay's recording is opened", fields: { length: "int" } },
  first_picture: {
    when: "the first picture is drawn (milliseconds since the page opened; the link's measured speed then, left out before it was measured), and how long the load waited in each of its steps: the recording, the renderer, the map, the first frame's data, the drawing",
    fields: {
      ms: "int",
      mbit: "number?",
      recording_ms: "int?",
      renderer_ms: "int?",
      map_ms: "int?",
      frame_ms: "int?",
      picture_ms: "int?",
    },
  },
  ui_ready: {
    when: "the page first takes input, once per page load (milliseconds since navigation start): a replay's controls, timeline and camera mounted; the Play page's Start usable; the landing page's first replay cards listed",
    fields: { ms: "int" },
  },
  watch: {
    when: "every minute while something happened, and as the page is hidden (hidden: sent then; playback may go on when the page is shown again): seconds watched (wall-clock) and video seconds played (the play head's advance, not seeks; missing in older events), the play head, the seeks begun (also one that another seek replaced before it was shown, which has no seek event), the link's measured speed and the kilobytes downloaded since the last",
    fields: {
      seconds: "number",
      video: "number?",
      position: "int",
      speed: "number",
      seeks: "int",
      sound: ["on", "off", "none"],
      hidden: "bool",
      mbit: "number?",
      kb: "int?",
    },
  },
  perf: {
    when: "every minute something was drawn while visible: frames drawn, their median and 95th-percentile time (ms), the render scale and pixel ratio, the speed asked for and the speed played or simulated at",
    fields: {
      frames: "int",
      frame_ms: "int",
      frame_p95: "int",
      scale: "number?",
      dpr: "number?",
      speed: "number?",
      actual: "number?",
    },
  },
  leave: {
    when: "the page was hidden (another tab, the app left, the screen locked) or unloaded (closed, navigated away; bfcache: kept to come back to): seconds watched in all (wall-clock), video seconds played in all (missing in older events), the play head, seconds since the page opened, and before the first picture the load's step and the megabytes it had downloaded (a skirmish or an engine page, once started)",
    fields: {
      why: ["hidden", "unload", "bfcache"],
      seconds: "number",
      video: "number?",
      position: "int?",
      since: "int",
      step: "word?",
      mb: "number?",
    },
  },
  back: {
    when: "the page was shown again after being hidden, or for the first time if it opened hidden, in a tab behind another (seconds away)",
    fields: { away: "int" },
  },
  view: { when: "the replay has played for ten seconds (once per page load)", fields: {} },
  stall: {
    when: "playback was held: waiting for data, retrying, offline, or a frame over a second (also while the page is hidden): held-frame if tasks held the main thread for most of it, else late-frame (waiting for the GPU or the browser, or a covered window); older events call both main-thread; question: the browser asked in it whether to leave the running game, and the time is the answer's (older events call it held-frame); file-wait: the game stood still for 200 ms or more while the engine waited for a file of the game (file), though the page may have gone on drawing. held: how long a long frame's tasks held the main thread (ms, less 50 for each task). hidden: the page was hidden when it began; shifts: how often the page was hidden or shown while it lasted. position: the play head, or a game's time. script, script_ms: a long frame's longest script, by its file, place and function (other: not ours), and its time; paused: how long scripts waited in a dialogue or for a synchronous request",
    fields: {
      kind: ["network", "retrying", "offline", "held-frame", "late-frame", "question", "file-wait"],
      ms: "int",
      held: "int?",
      position: "int",
      hidden: "bool",
      shifts: "int",
      script: "path?",
      script_ms: "int?",
      paused: "int?",
      file: "path?",
    },
  },
  converted_open: {
    when: "a replay converted on demand became ready while its page waited for it, and opens: the seconds since it was asked for, and how many it was told to take",
    fields: { waited_s: "int", estimate_s: "int" },
  },
  slow_link: {
    when: "the link is slower than the stream needs",
    fields: { mbit: "number", need_mbit: "number", position: "int" },
  },
  error: {
    when: "an error, a refused promise, a resource that failed, a lost graphics device, a worker's error, or a failed load (a skirmish's engine that stopped with an error is one): its class, whole message, stack frames, causes and signature; the engine's last log lines for a load or engine failure; the page's state (loading, shown), the play head and seconds since the page opened, the engine build, and for a load that a file ended, the host it was asked of. Only the first of a signature and at most 10 a page load (3 a minute) are sent so; the rest are counted (error_repeat)",
    fields: {
      kind: ["error", "rejection", "resource", "device-lost", "load", "worker", "engine"],
      class: "class?",
      message: "text",
      stack: "stack?",
      cause: "text?",
      sig: "sig",
      log: "log?",
      state: ["loading", "shown"],
      step: "word?",
      position: "int?",
      since: "int",
      arch: "word?",
      build: "word?",
      tag: "word?",
      path: "path?",
      host: "word?",
      worker: "word?",
    },
  },
  file_retry: {
    when: "a file of the page's own did not load and was asked for again: the page's script (the page loaded again by itself or by the card's button), a part loaded when needed, a stylesheet. recovered: a later try brought it, gave_up: none did, and the page says so, or goes on without a stylesheet. tries: how many there were after the first. A script given up is told by the page itself, as old_browser is, once for each time the card is shown",
    fields: {
      what: ["script", "part", "style"],
      outcome: ["recovered", "gave_up"],
      tries: "int",
    },
  },
  graphics: {
    when: "a page starts to draw a map or a replay: with which renderer, whether WebGPU was to be had and if not why, whether a graphics card draws or the processor (software), and roughly which: the card's maker and family, never its model, and what the browser reaches it through",
    fields: {
      with: ["webgpu", "webgl2"],
      webgpu: "word",
      by: ["card", "software", "unknown"],
      maker: "word?",
      family: "word?",
      layer: "word?",
    },
  },
  graphics_recovery: {
    when: "after a replay page lost its graphics (error, kind device-lost): recovered when the page that loaded again by itself or by the card's button shows its first picture, gave_up when the card is shown instead; tries: the automatic reloads of the last five minutes in this tab",
    fields: { outcome: ["recovered", "gave_up"], tries: "int" },
  },
  blocked: {
    when: "a script of another site the page adds did not load, most likely refused by a blocker (Cloudflare Web Analytics' beacon: its visit counts leave this visitor out); once per page load",
    fields: { what: ["web_analytics"] },
  },
  error_repeat: {
    when: "errors not sent in full since the last batch (a repeat of a signature, or past the caps): how many, first and last seen (seconds since the page opened)",
    fields: {
      sig: "sig",
      kind: ["error", "rejection", "resource", "device-lost", "load", "worker", "engine"],
      count: "int",
      first: "int",
      last: "int",
    },
  },
  zoom: {
    when: "at the minute's end, if the camera's distance changed by a tenth since the last one",
    fields: { distance: "int" },
  },
};

export const ACTIONS = {
  play: { when: "playback is resumed", fields: {} },
  pause: { when: "playback is paused", fields: {} },
  seek: {
    when: "a jump in time ended: from and to (seconds), how long until it was shown (ms), how it was asked for (timeline, keys, another control, a link's start, the place left last time, the page itself)",
    fields: {
      from: "int",
      to: "int",
      ms: "int",
      via: ["timeline", "keys", "control", "link", "resume", "auto"],
    },
  },
  speed: { when: "the playback speed changed", fields: { speed: "number" } },
  sound: { when: "the sound was turned on or off", fields: { state: ["on", "off"] } },
  volume: {
    when: "a volume slider was set",
    fields: { channel: ["master", "effects"], level: "int" },
  },
  share: {
    when: "a link to a replay or moment was shared or copied",
    fields: { via: ["bar", "menu", "card", "waiting"] },
  },
  fullscreen: { when: "fullscreen was entered or left", fields: { on: "bool" } },
  panel: {
    when: "a panel, menu or dialogue was opened or closed",
    fields: { item: PANELS, open: "bool" },
  },
  follow: {
    when: "a player's camera was followed, or the camera was freed (slot -1)",
    fields: { slot: "int" },
  },
  fog: {
    when: "the fog of war changed: -1 off, else the team seen (counted from 0)",
    fields: { team: "int" },
  },
  player_row: { when: "a player's row in the overview was opened", fields: { slot: "int" } },
  select: { when: "units were selected (how many; none: cleared)", fields: { count: "int" } },
  graph: { when: "the graph's measure was changed", fields: { metric: "word" } },
  setting: {
    when: "a setting was changed (which, and to what)",
    fields: { item: SETTINGS, value: "word" },
  },
  chat: {
    when: "the chat view was used (a line chosen, a player's or an audience's lines, a search: its length, jump to now)",
    fields: { action: ["line", "sender", "audience", "search", "now"], length: "int?" },
  },
  events: {
    when: "the Events panel was used (a tab chosen, a player's events, a row pressed, more rows, jump to now, what comes shown or hidden)",
    fields: {
      action: ["tab", "player", "row", "more", "now", "future"],
      tab: "word?",
    },
  },
  feedback: {
    when: "the feedback form was opened, sent or closed",
    fields: { step: ["open", "send", "close"], kind: ["bug", "request", "none"] },
  },
  link: { when: "a link of the page was followed", fields: { item: "word" } },
  button: {
    when: "a minor button was pressed (copy information, retry, dismiss, restart)",
    fields: { item: "word" },
  },
};

export const LANDING = {
  search: {
    when: "a search was entered (its length; the text is never sent)",
    fields: { length: "int" },
  },
  order: { when: "the list's order was chosen", fields: { order: "word" } },
  filter: {
    when: "a filter was chosen (a tag's name is not sent; a switch says on or off; clear: all cleared)",
    fields: { item: FILTERS, value: "word?", on: "bool?" },
  },
  replay_open: {
    when: "a replay was opened from the list, or as the next one from the end of another (via next)",
    fields: { replay: "replay", via: ["card", "play", "link", "next"] },
  },
  convert: {
    when: "a replay was submitted to be converted, and what the site answered: accepted (also when it was on its way already), ready, tried (it was tried before and cannot be converted), paused (the job takes no requests), or why not",
    fields: {
      result: [
        "accepted",
        "ready",
        "tried",
        "paused",
        "unknown_replay",
        "engine_version",
        "too_short",
        "too_long",
        "queue_full",
        "rate_limited",
        "bar_unanswered",
        "unavailable",
        "failed",
      ],
    },
  },
  players_more: { when: "a card's hidden players were shown", fields: {} },
};

// The skirmish page: one game's start, loading, minute marks and end. A game on BAR's server (mode
// online) has no setup here, so its map, side, shape and scenario are left out.
export const SKIRMISH = {
  skirmish_start: {
    when: "a skirmish starts loading (the setup as chosen, the engine build; an online game has only the AI)",
    fields: {
      mode: ["local", "online"],
      map: "word?",
      side: "word?",
      ai: "word",
      shape: "word?",
      scenario: "word?",
      arch: ["wasm32", "wasm64"],
      build: "word?",
    },
  },
  skirmish_loaded: {
    when: "the game's first picture after its start is drawn: milliseconds since the page opened, the player's placing included; the load's parts in milliseconds, each from the one before (files: from the start's press, what was still to look up and download; program: the engine's program fetched and started; boot: the engine until it opens the archives; archive: the archives checked; map, game: loaded, the game until its first frame or, where the player places a start, until the map shows; shown: from a first frame until the map shows; ready: from then until a frame after the start is drawn, the player's placing included), a part the load did not go through left out; the megabytes downloaded and found stored, and ahead_mb, those of the downloaded that came while the setup card was still open (left out where nothing is fetched ahead); whether the game went on from a snapshot of its loaded state (used) or loaded because one could not be used (refused), was waited for in vain (gave_up), would have taken too long (too_far) or was of other games only (none_fits, on the first map), left out where there was none or none was tried",
    fields: {
      ms: "int",
      files_ms: "int?",
      program_ms: "int?",
      boot_ms: "int?",
      archive_ms: "int?",
      map_ms: "int?",
      game_ms: "int?",
      shown_ms: "int?",
      ready_ms: "int?",
      mb: "int?",
      stored_mb: "int?",
      ahead_mb: "int?",
      snapshot: "word?",
    },
  },
  engine_loaded: {
    when: "an engine replay or a battle watched live has loaded: its first picture is drawn once the game runs. Milliseconds since the page opened, a hidden tab's time included (back tells it), and the load's parts and megabytes as in skirmish_loaded",
    fields: {
      ms: "int",
      files_ms: "int?",
      program_ms: "int?",
      boot_ms: "int?",
      archive_ms: "int?",
      map_ms: "int?",
      game_ms: "int?",
      ready_ms: "int?",
      mb: "int?",
      stored_mb: "int?",
    },
  },
  wasm32_retry: {
    when: "a skirmish that could not start on the 64-bit engine starts again by itself on the 32-bit one, on a new page load: for memory the browser would not give, or because the browser reads wrongly above 4 GiB (wrong_reads)",
    fields: { why: ["memory", "wrong_reads"] },
  },
  skirmish_early_map: {
    when: "the page shows a skirmish's map before the engine has loaded, and the player can choose a start (milliseconds since the page opened); a load without this event has only its loading screen",
    fields: { ms: "int" },
  },
  skirmish_handed_over: {
    when: "the map shown early gave way to the game's own picture (milliseconds since the page opened): whether the player had placed a start and pressed Ready by then, and whether the engine took them",
    fields: { ms: "int", placed: "bool", ready: "bool", taken: "bool" },
  },
  skirmish_progress: {
    when: "every minute while a game runs (its game time so far; whether this client is out of sync; the engine's memory in MiB, by 64, once it runs)",
    fields: { seconds: "int", desync: "bool", memory_mb: "int?" },
  },
  skirmish_first: {
    when: "what a player has done or met so far in a game, each with the game's time in seconds at its first time, looked at once a second from the game's start; what is left out has not happened. Sent with a batch (each minute, as the page is hidden or left) when there is something new, and once with nothing: a game's last one holds all. select_s: units selected (with the pointer), order_s: an order given with the pointer other than to build (a factory's orders and a stop from BAR's menus are not seen), choose_s: a building chosen to be placed, place_s: one placed, built_s: a unit or building of theirs finished, camera_s: the camera moved by a tenth, loss_s: a unit of theirs gone (also taken, or a building site given up; the loss that ended the game may be missing), enemy_s: an enemy's unit in sight",
    fields: {
      select_s: "int?",
      order_s: "int?",
      choose_s: "int?",
      place_s: "int?",
      built_s: "int?",
      camera_s: "int?",
      loss_s: "int?",
      enemy_s: "int?",
    },
  },
  load_lost: {
    when: "a skirmish's tab died without a word while it loaded or ran (killed for lack of memory, a crash, a browser ended hard), told by the next page load of any page in this browser, at most 7 days later: whether it was loading or shown (as in error), the load's step (placing: the map shows and a start is chosen), the seconds since the load began at its last sign of life (one every 5 s, a minute in a hidden tab), whether its tab was hidden then, and the engine. Where the whole browser died, its storage may be up to a minute behind",
    fields: {
      state: ["loading", "shown"],
      step: "word?",
      seconds: "int",
      hidden: "bool",
      arch: ["wasm32", "wasm64"],
    },
  },
  skirmish_end: {
    when: "the game ended: won, lost or stopped by the engine (its game time)",
    fields: { result: ["won", "lost", "ended"], seconds: "int" },
  },
  desync: {
    when: "an engine replay went out of sync with the recorded game: its checksum of a frame is none of the players' (the game time of that frame, seconds); once per page load",
    fields: { position: "int" },
  },
  catch_up: {
    when: "the engine, rejoined into a running online game, has caught up (seconds it took)",
    fields: { seconds: "int" },
  },
};

// Why a login to BAR's lobby failed: codes of ours, never the server's text, which may hold a name.
const LOGIN_REASONS = [
  "none",
  "wrong_details",
  "unverified",
  "inactive",
  "banned",
  "too_many",
  "full",
  "denied_other",
  "no_connection",
  "timeout",
  "page_error",
];

// BAR online: the lobby page. Names, passwords and battle titles have no field.
export const ONLINE = {
  login: {
    when: "a login to BAR's lobby succeeded or was refused (kept: the remembered or tab's login was used), and why it failed (none when it did not)",
    fields: { ok: "bool", kept: "bool", reason: LOGIN_REASONS },
  },
  ping: {
    when: "once a minute while a connection is open, its round trips in that minute: the lobby on BAR's server (PING to PONG), a room by link's socket (ping to pong), and an online game, a room game or a battle watched live (the engine's own ping of this client). via: the hosted relay, a relay of one's own, or the room's socket",
    fields: {
      link: ["lobby", "room", "game"],
      via: ["relay", "own_relay", "room"],
      median_ms: "int",
      p95_ms: "int",
      max_ms: "int",
      samples: "int",
    },
  },
  battle: {
    when: "a battle was entered (watching, joining a room as a player or spectator, a game against an AI, a rejoin): how it ended and how long it took",
    fields: {
      action: ["watch", "join", "spectate", "play", "rejoin"],
      result: ["ready", "failed", "left"],
      seconds: "int",
    },
  },
  quick_match: {
    when: "a press of Quick match on the Open games page ended: a game started with someone (joined: in their waiting room, merged: our waiting room gave way to theirs, met: they came to ours), the skirmish link was followed, it was cancelled (also by leaving the page), or it failed; the seconds since the press",
    fields: {
      shape: ["1v1"],
      result: ["joined", "merged", "met", "skirmish", "cancelled", "failed"],
      waited_s: "int",
    },
  },
  disconnect: {
    when: "the lobby's connection ended without a logout, or an online game's engine stopped",
    fields: { kind: ["lobby", "game"] },
  },
  sync_error: {
    when: "the game server said our engine went out of sync in an online game: the game time of that frame (seconds), the frame, our checksum and the right one, watched or played, the engine, the game's version and map, and the engine's last log lines without chat and names; once per page load",
    fields: {
      position: "int",
      frame: "int",
      got: "word",
      correct: "word",
      role: ["watch", "play"],
      arch: "word?",
      build: "word?",
      game: "text?",
      map: "text?",
      log: "log?",
    },
  },
};

export const GROUPS = {
  Measured: MEASURED,
  "Interface actions": ACTIONS,
  "Landing page": LANDING,
  Skirmish: SKIRMISH,
  "BAR online": ONLINE,
};

export const EVENTS = { ...MEASURED, ...ACTIONS, ...LANDING, ...SKIRMISH, ...ONLINE };

const WORD = /^[a-z0-9][a-z0-9_.:-]{0,31}$/;
const CLASS = /^[A-Za-z_$][\w$.]{0,39}$/;
const SIG = /^([0-9a-f]{8}|other)$/;
const TEXT_CAPS = { path: 120, text: 1024, stack: 4096, log: 2048 };
const LINES = new Set(["stack", "log"]);
const BOOLEANS = new Map([
  [true, true],
  [false, false],
  ["1", true],
  ["0", false],
  ["true", true],
  ["false", false],
]);

const isOptional = (type) => typeof type === "string" && type.endsWith("?");

function numberOf(value) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

const baseType = (type) => (isOptional(type) ? type.slice(0, -1) : type);

// Text capped to its kind's length, on one line unless the kind keeps lines; empty is none.
function textValue(kind, value) {
  if (typeof value !== "string" || value === "") return undefined;
  const text = LINES.has(kind) ? value : value.replace(/[\r\n]+/g, " ");
  return [...text]
    .filter((c) => !isControl(c.codePointAt(0)))
    .join("")
    .slice(0, TEXT_CAPS[kind]);
}

// The Worker refuses control characters other than a tab or a line break.
const isControl = (code) =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f);

export function fieldValue(type, value) {
  if (Array.isArray(type)) return type.includes(value) ? value : undefined;
  switch (baseType(type)) {
    case "int":
      return Number.isInteger(numberOf(value)) ? numberOf(value) : undefined;
    case "number":
      return numberOf(value);
    case "bool":
      return BOOLEANS.get(value);
    case "word":
      return typeof value === "string" && WORD.test(value) ? value : undefined;
    case "replay":
      return isReplayId(value) ? value : undefined;
    case "class":
      return typeof value === "string" && CLASS.test(value) ? value : undefined;
    case "sig":
      return typeof value === "string" && SIG.test(value) ? value : undefined;
    case "path":
    case "text":
    case "stack":
    case "log":
      return textValue(baseType(type), value);
    default:
      return undefined;
  }
}

// Null when the name is unknown or a required field is missing or does not fit.
export function checkedEvent(name, fields = {}) {
  const entry = Object.hasOwn(EVENTS, name) ? EVENTS[name] : null;
  if (entry === null) return null;
  const event = { name };
  for (const [key, type] of Object.entries(entry.fields)) {
    const value = fieldValue(type, fields[key]);
    if (value !== undefined) event[key] = value;
    else if (!isOptional(type)) return null;
  }
  return event;
}
