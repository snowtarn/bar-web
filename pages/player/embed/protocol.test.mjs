import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PATHS } from "../../ui/icons.mjs";
import {
  ALL_PARTS,
  BUTTON_SPOTS,
  FROM_PLAYER,
  ICONS,
  PARTS,
  SHAPES,
  TO_PLAYER,
  TOPICS,
} from "./protocol.mjs";
import { stillThere } from "./still-there.mjs";

// What protocol 1 was when websites began to rely on it. Never change a line of protocol-1.json:
// what is new is added to it.
const { toPlayer, fromPlayer, names } = JSON.parse(
  readFileSync(new URL("./protocol-1.json", import.meta.url), "utf8"),
);

test("every message, field and type of protocol 1 is as it was", () => {
  stillThere(toPlayer, TO_PLAYER, "to the player");
  stillThere(fromPlayer, FROM_PLAYER, "from the player");
});

test("the file says all there is now, so that it keeps what is added", () => {
  assert.deepEqual(toPlayer, TO_PLAYER);
  assert.deepEqual(fromPlayer, FROM_PLAYER);
  assert.deepEqual(names, {
    parts: [...PARTS, ALL_PARTS],
    topics: TOPICS,
    spots: BUTTON_SPOTS,
    icons: ICONS,
    shapes: SHAPES,
  });
});

test("a field added to a message a page sends may be left out", () => {
  const needed = (fields) => Object.entries(fields).filter(([, t]) => !`${t}`.endsWith("?"));
  const first = { open: ["protocol"], camera: ["x", "z"], bytes: ["id"] };
  for (const [name, wanted] of Object.entries(first))
    assert.deepEqual(
      needed(TO_PLAYER[name]).map(([field]) => field),
      wanted,
    );
});

test("each topic is a message, and each icon is drawn", () => {
  for (const topic of TOPICS) assert.ok(FROM_PLAYER[topic], topic);
  for (const icon of ICONS) assert.ok(PATHS[icon], icon);
});

test("the documentation names every message, field, part, topic and icon", () => {
  const text = readFileSync(new URL("../../../docs/embedding.md", import.meta.url), "utf8");
  const fieldsOf = (fields) =>
    Object.entries(fields).flatMap(([name, type]) => [
      name,
      ...(Array.isArray(type) ? fieldsOf(type[0]) : []),
    ]);
  const messages = { ...TO_PLAYER, ...FROM_PLAYER };
  const all = [...Object.keys(messages), ...Object.values(messages).flatMap(fieldsOf)];
  for (const name of [...all, ...PARTS, ALL_PARTS, ...TOPICS, ...ICONS, ...SHAPES, ...BUTTON_SPOTS])
    assert.ok(text.includes(`\`${name}\``), `${name} is not in docs/embedding.md`);
});
