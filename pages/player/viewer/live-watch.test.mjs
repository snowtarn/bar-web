import assert from "node:assert/strict";
import { test } from "node:test";
import { startLiveWatch } from "./live-watch.mjs";

globalThis.document = {
  createElement: () => ({
    id: "",
    type: "",
    textContent: "",
    onclick: null,
    dataset: {},
    append() {},
    remove() {},
    setAttribute() {},
  }),
};

const ENDED_LIVE = { phase: "idle", ended: "battle-ended" };
const STALLED = "engine stopped: no new picture for 9 s";
const FRAME = 30 * 600; // the engine at 10:00

// A live watch whose lobby answers `state`, stopped when test `t` ends; `answer(next)` changes the
// lobby's answer and reads it.
async function watching(t, state) {
  let answer = state;
  const lobby = { state: async () => answer, leaveGame: async () => {} };
  const body = { append: (button) => (body.button = button) };
  const live = startLiveWatch("https://site.test/viewer", body, { lobby, back() {} });
  t.after(() => live.stop());
  live.serverFrame(30 * 700); // the server's last report: 11:40
  await live.battle();
  return {
    live,
    button: body.button,
    async answer(next) {
      answer = next;
      await live.battle();
    },
  };
}

test("a battle ended live while the engine is behind plays on with what is left", async (t) => {
  const { live, answer } = await watching(t, { phase: "ready" });
  await answer(ENDED_LIVE);
  assert.equal(live.ended(undefined), undefined);
  assert.equal(live.skipSleep({ frame: FRAME }), true);
  assert.equal(live.bar({ frame: FRAME, fps: 60 }).short, "Ended · 1:40 left");
});

test("a battle ended live is over once the engine has stopped", async (t) => {
  const { live, answer } = await watching(t, { phase: "ready" });
  await answer(ENDED_LIVE);
  assert.equal(live.ended(STALLED), "the battle has ended");
  assert.equal(live.skipSleep({ frame: FRAME }), false);
  assert.equal(live.bar({ frame: FRAME, fps: 0 }), null);
});

test("the engine's game over ends a battle the lobby still runs", async (t) => {
  const { live } = await watching(t, { phase: "ready" });
  live.gameOver();
  assert.equal(live.ended(undefined), "the battle has ended");
});

test("the way out names where it leads: the battle's room, or the list for a watch from there", async (t) => {
  for (const [kind, label] of [
    ["join", "Back to the room"],
    ["spectate", "Back to the battles"],
  ]) {
    const { live, button } = await watching(t, { phase: "ready", kind });
    live.gameOver();
    live.text({ frame: FRAME, fps: 30 });
    assert.equal(button.textContent, label);
  }
});

test("leaving the battle ends the spectate at once", async (t) => {
  const { live, answer } = await watching(t, { phase: "ready" });
  await answer({ phase: "idle", ended: "leave-requested" });
  assert.equal(live.ended(undefined), "you have left the battle");
});
