// The embedded skirmish's messages, protocol 1 (docs/embedding.md says what each means). These
// names and types stay as they are for good: pages that we do not know rely on them. New ones may
// be added; each end passes over what it does not know (embed/messages.mjs).

export const PROTOCOL = 1;

/** What the page around the game says. */
export const TO_SKIRMISH = {
  open: {
    protocol: "whole",
    map: "text?",
    players: "text?",
    difficulty: "text?",
    off: "words?",
    state: "words?",
  },
  start: {},
  off: { parts: "words" },
  state: { topics: "words" },
  play: {},
  pause: {},
  speed: { speed: "number" },
  camera: {
    x: "number",
    y: "number?",
    z: "number",
    distance: "number?",
    yaw: "number?",
    pitch: "number?",
  },
  quality: { quality: "text" },
  ping: { id: "whole" },
};

/** What the game says. */
export const FROM_SKIRMISH = {
  ready: { protocol: "whole", newTab: "yes" },
  opened: {},
  started: {},
  ended: { won: "yes?" },
  error: { kind: "text", text: "text" },
  time: { seconds: "number", speed: "number", paused: "yes" },
  economy: {
    metal: "number",
    metalStorage: "number",
    metalIncome: "number",
    metalExpense: "number",
    energy: "number",
    energyStorage: "number",
    energyIncome: "number",
    energyExpense: "number",
  },
  view: { x: "number", z: "number", distance: "number", yaw: "number", pitch: "number" },
  pong: { id: "whole" },
};

/** The topics of `state`: each is a message of the same name. */
export const TOPICS = ["time", "economy", "view"];

/** What `off` can switch off; "all" is all of them. The game's own panels always stay. */
export const PARTS = ["speed", "minimap", "fullscreen", "loading", "end"];

export const QUALITIES = ["low", "medium", "high", "ultra"];
