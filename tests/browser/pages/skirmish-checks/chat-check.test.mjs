import assert from "node:assert/strict";
import { test } from "node:test";
import { checkChat, shownTexts } from "./chat-check.mjs";

const wait = { timeoutMs: 50, tick: () => new Promise((resolve) => setImmediate(resolve)) };

// An engine that logs each "say" as the player's chat line, and a screen that shows it or not.
function fakeGame({ echoes = true, shows = true } = {}) {
  const listeners = [];
  const screen = [];
  const channel = {
    action([line]) {
      const text = line.replace(/^say /, "");
      if (echoes)
        for (const listen of listeners) listen([`[t=00:00:01.000000][f=0000030] <Me> ${text}`]);
      if (shows) screen.push(`Me: ${text}`);
    },
  };
  const chat = { listen: (fn) => listeners.push(fn) && (() => {}), spectators: new Set() };
  return { channel, chat, shown: () => screen };
}

test("a line said comes back as the player's chat line and is shown", async () => {
  const result = await checkChat({ ...fakeGame(), said: "chat check 1", wait });
  assert.equal(result.ok, true);
  assert.equal(result.from, "Me");
  assert.deepEqual(result.problems, []);
});

test("a line the engine never logs, or the screen never shows, fails the check", async () => {
  const silent = await checkChat({ ...fakeGame({ echoes: false }), said: "x 1", wait });
  assert.deepEqual(silent.problems, ["the line said never came back in the engine's log"]);
  const unseen = await checkChat({ ...fakeGame({ shows: false }), said: "x 2", wait });
  assert.deepEqual(unseen.problems, ["the line said is not shown to the player"]);
});

test("the texts shown come from the phone's chat when there is one, else BAR's chat panel", () => {
  const phoneLines = { children: [{ textContent: "Me: hi" }] };
  assert.deepEqual(shownTexts({ phoneLines })(), ["Me: hi"]);
  const barui = {
    labels: () => [
      { panel: "gui_chat.lua", text: "Me: hi" },
      { panel: "gui_info.lua", text: "Commander" },
    ],
  };
  assert.deepEqual(shownTexts({ barui })(), ["Me: hi"]);
});
