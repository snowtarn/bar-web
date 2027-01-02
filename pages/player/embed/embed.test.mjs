import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { mount, mountSkirmish } from "./embed.mjs";

const PLAYER = "https://player.example/embed/replay";
const sent = [];
const frame = { contentWindow: { postMessage: (data) => sent.push(data) }, style: {}, remove() {} };
let players = [];

beforeEach(() => {
  sent.length = 0;
  globalThis.window = new EventTarget();
  globalThis.location = { href: "https://page.example/" };
  globalThis.document = { createElement: () => frame };
});
afterEach(() => {
  for (const player of players) player.remove();
  players = [];
  delete globalThis.window;
  delete globalThis.location;
  delete globalThis.document;
});

function mounted(options) {
  const player = mount(
    { append() {} },
    { player: PLAYER, recording: async () => null, ...options },
  );
  players.push(player);
  return player;
}

const say = (data) =>
  window.dispatchEvent(
    Object.assign(new Event("message"), {
      source: frame.contentWindow,
      origin: "https://player.example",
      data,
    }),
  );
const types = () => sent.map((message) => message.type);
const settled = () => new Promise((resolve) => setTimeout(resolve));

test("the player is opened with the topics that the page listens to", () => {
  mounted({ off: ["resources"], seconds: 5, on: { time() {}, ended() {} } });
  say({ type: "ready", protocol: 1 });
  assert.deepEqual(sent, [
    { type: "open", protocol: 1, off: ["resources"], state: ["time"], seconds: 5, paused: null },
  ]);
});

test("a skirmish has its own page and messages", () => {
  const options = { map: "pinewood", on: { time() {}, players() {} } };
  const game = mountSkirmish({ append() {} }, { player: PLAYER, ...options });
  players.push(game);
  say({ type: "ready", protocol: 1, newTab: false });
  assert.deepEqual(sent, [
    {
      type: "open",
      protocol: 1,
      off: [],
      state: ["time"],
      map: "pinewood",
      players: null,
      difficulty: null,
    },
  ]);
  assert.match(frame.allow, /cross-origin-isolated/);
  assert.throws(() => game.send("seek", { seconds: 1 }), /no message "seek"/);
});

test("what is sent early waits for the player", () => {
  const player = mounted();
  player.send("seek", { seconds: 3 });
  player.send("buttons", { buttons: [] });
  assert.deepEqual(types(), []);
  say({ type: "ready", protocol: 1 });
  assert.deepEqual(types(), ["open", "buttons", "seek"]);
});

test("a player that loads anew is told what stays, and not where to seek", () => {
  const player = mounted();
  player.send("off", { parts: ["all"] });
  player.send("seek", { seconds: 3 });
  say({ type: "ready", protocol: 1 });
  sent.length = 0;
  say({ type: "ready", protocol: 1 });
  assert.deepEqual(types(), ["open", "off"]);
});

test("a wrong message is refused where it is sent", () => {
  assert.throws(() => mounted().send("seek", { seconds: "3" }), /seek.seconds/);
  assert.throws(() => mounted().send("dance"), /no message/);
});

test("a file is handed over, or said not to be there, or to have failed", async (t) => {
  t.mock.method(console, "warn", () => {});
  const files = { a: async () => new ArrayBuffer(2), b: async () => null };
  const recording = (name) => files[name]?.() ?? Promise.reject(new Error("offline"));
  mounted({ recording });
  ["a", "b", "c"].forEach((name, id) => {
    say({ type: "file", id, name });
  });
  await settled();
  const answers = sent.sort((a, b) => a.id - b.id).map((m) => m.bytes?.byteLength ?? m.failed);
  assert.deepEqual(answers, [2, undefined, true]);
});
