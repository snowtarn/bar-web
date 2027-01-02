import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ALL_PARTS } from "../embed/protocol.mjs";
import { stillThere } from "../embed/still-there.mjs";
import { DIFFICULTIES, MAP_NAMES, PLAYERS } from "./choice.mjs";
import { FROM_SKIRMISH, PARTS, QUALITIES, TO_SKIRMISH, TOPICS } from "./protocol.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// What protocol 1 was when websites began to rely on it. Never change a line of protocol-1.json:
// what is new is added to it.
const { toSkirmish, fromSkirmish, names } = JSON.parse(read("./protocol-1.json"));

test("every message, field and type of protocol 1 is as it was", () => {
  stillThere(toSkirmish, TO_SKIRMISH, "to the game");
  stillThere(fromSkirmish, FROM_SKIRMISH, "from the game");
});

test("the file says all there is now, so that it keeps what is added", () => {
  assert.deepEqual(toSkirmish, TO_SKIRMISH);
  assert.deepEqual(fromSkirmish, FROM_SKIRMISH);
  assert.deepEqual(names, {
    parts: [...PARTS, ALL_PARTS],
    topics: TOPICS,
    qualities: QUALITIES,
    players: PLAYERS,
    difficulties: DIFFICULTIES,
  });
});

test("each topic is a message", () => {
  for (const topic of TOPICS) assert.ok(FROM_SKIRMISH[topic], topic);
});

test("the documentation names every message, field, part, topic and choice", () => {
  const skirmishPart = read("../../../docs/embedding.md").split("\n# A skirmish")[1];
  const messages = { ...TO_SKIRMISH, ...FROM_SKIRMISH };
  const fields = Object.values(messages).flatMap((message) => Object.keys(message));
  const all = [...Object.keys(messages), ...fields, ...Object.values(names).flat(), ...MAP_NAMES];
  for (const name of all)
    assert.ok(skirmishPart.includes(`\`${name}\``), `${name} is not in docs/embedding.md`);
});
