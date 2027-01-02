// The embedded replay player's messages, protocol 1 (docs/embedding.md says what each means).
// These names and types stay as they are for good: pages that we do not know rely on them. New
// ones may be added; each end passes over what it does not know (messages.mjs).

export const PROTOCOL = 1;

const RESOURCES = {
  metal: "number",
  metalStorage: "number",
  metalIncome: "number",
  metalExpense: "number",
  energy: "number",
  energyStorage: "number",
  energyIncome: "number",
  energyExpense: "number",
};

const ECONOMY = { player: "whole", side: "whole", ...RESOURCES };
// Of the player whose details are open alone.
const DETAILS = { units: "whole?", killed: "whole?", lost: "whole?" };

const PLACE = { x: "number?", y: "number?", z: "number?" };

/** What the page around the player says. */
export const TO_PLAYER = {
  open: { protocol: "whole", off: "words?", state: "words?", seconds: "number?", paused: "yes?" },
  bytes: { id: "whole", bytes: "bytes?", failed: "yes?" },
  off: { parts: "words" },
  state: { topics: "words" },
  play: {},
  pause: {},
  seek: { seconds: "number" },
  speed: { speed: "number" },
  follow: { player: "whole?", toggle: "yes?" },
  fog: { side: "whole?", toggle: "yes?" },
  choose: { player: "whole?" },
  camera: {
    x: "number",
    y: "number?",
    z: "number",
    distance: "number?",
    yaw: "number?",
    pitch: "number?",
  },
  quality: { quality: "text" },
  moment: { id: "text", seconds: "number", ...PLACE },
  timeline: {
    groups: [{ id: "text", label: "text", icon: "text?", colour: "colour?", shape: "text?" }, 12],
    events: [
      { id: "text", group: "text", seconds: "number", label: "text", player: "whole?", ...PLACE },
      2000,
    ],
  },
  buttons: {
    buttons: [{ id: "text", label: "text", icon: "text", spot: "text", on: "yes?" }, 8],
  },
  markers: {
    markers: [
      {
        id: "text",
        label: "text?",
        icon: "text?",
        colour: "colour?",
        ...PLACE,
        unit: "whole?",
        from: "number?",
        to: "number?",
        radius: "number?",
      },
      200,
    ],
  },
  ping: { id: "whole" },
};

/** What the player says. */
export const FROM_PLAYER = {
  ready: { protocol: "whole" },
  file: { id: "whole", name: "text" },
  opened: { seconds: "number" },
  ended: {},
  error: { kind: "text", text: "text" },
  time: {
    seconds: "number",
    length: "number",
    speed: "number",
    paused: "yes",
    seeking: "yes",
    ended: "yes",
    firstFrame: "whole?",
    moment: "text?",
    winner: "whole?",
  },
  players: {
    players: [
      {
        player: "whole",
        side: "whole",
        name: "text",
        colour: "colour",
        out: "yes",
        camera: "yes",
        startName: "text?",
        ai: "yes?",
      },
      256,
    ],
    spectators: [{ name: "text" }, 256],
  },
  economy: {
    players: [{ ...ECONOMY, ...DETAILS }, 256],
    seconds: "number?",
    outOrHidden: [
      { ...ECONOMY, metalExpense: "number?", energyExpense: "number?", ...DETAILS },
      256,
    ],
  },
  game: {
    wind: "number?",
    commanders: "whole?",
    sides: [{ side: "whole", commanders: "whole" }, 256],
  },
  view: {
    player: "whole?",
    side: "whole?",
    x: "number",
    z: "number",
    distance: "number",
    yaw: "number",
    pitch: "number",
    quality: "text",
    spoilers: "yes?",
    chosen: "whole?",
  },
  events: {
    events: [{ seconds: "number", kind: "text", player: "whole?", side: "whole?", ...PLACE }, 5000],
  },
  timelineClick: { id: "text" },
  buttonClick: { id: "text" },
  markerClick: { id: "text" },
  pong: { id: "whole" },
};

/** The topics of `state`: each is a message of the same name. */
export const TOPICS = ["time", "players", "economy", "game", "view", "events"];

/** What `off` can switch off, by the interface's own names; "all" is the bare picture. */
export const PARTS = [
  "timeline",
  "buttons",
  "players",
  "resources",
  "minimap",
  "unit",
  "chat",
  "events",
  "captions",
  "loading",
  "end",
  "names",
];
export const ALL_PARTS = "all";

export const BUTTON_SPOTS = ["bar", "menu"];

/** Of ui/icons.mjs, those another page may use. */
export const ICONS = [
  "flag",
  "eye",
  "camera",
  "players",
  "map",
  "unit",
  "chat",
  "home",
  "filter",
  "sort",
  "ahead",
  "share",
  "sound",
  "menu",
  "close",
  "up",
  "down",
  "left",
  "right",
];

/** What a mark without an icon can look like (ui/interface.css); any other name is a square. */
export const SHAPES = ["triangle-down", "chevron", "arrow"];
