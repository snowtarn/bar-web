import assert from "node:assert/strict";
import { test } from "node:test";
import { toldTopics } from "./told-topics.mjs";

// A player that tells each topic its own name when it is asked for it.
function fakePlayer() {
  const asked = [];
  const hears = {};
  return {
    asked,
    hears,
    on: (more) => Object.assign(hears, more),
    send(_state, { topics }) {
      asked.push(topics);
      for (const topic of topics) hears[topic](topic);
    },
  };
}

test("it draws once with all that is told in a turn", async () => {
  const player = fakePlayer();
  const drawn = [];
  const show = toldTopics(player, ["a", "b"], (told) => drawn.push({ ...told }));
  show(true);
  show(true);
  await null;
  player.hears.b("new");
  await null;
  assert.deepEqual(drawn, [
    { a: "a", b: "b" },
    { a: "a", b: "new" },
  ]);
  assert.deepEqual(player.asked, [["a", "b"]]);
});

test("while it is off it asks for nothing and does not draw", async () => {
  const player = fakePlayer();
  const show = toldTopics(player, ["a"], () => assert.fail("drawn"));
  show(true);
  show(false);
  await null;
  assert.deepEqual(player.asked, [["a"], []]);
});
