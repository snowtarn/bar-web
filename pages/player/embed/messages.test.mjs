import assert from "node:assert/strict";
import { test } from "node:test";
import { chance } from "../../../renderer/ts/stream/src/testing/damage.ts";
import { checkedMessage, Messages, WrongMessage } from "./messages.mjs";
import { FROM_PLAYER, TO_PLAYER } from "./protocol.mjs";

const TABLE = {
  go: { to: "number", fast: "yes?", stops: [{ name: "text" }, 2] },
  paint: { colour: "colour", names: "words" },
};
const go = (fields) => checkedMessage(TABLE, { type: "go", to: 1, stops: [], ...fields });

test("a message keeps the fields of its table, and null for what it leaves out", () => {
  assert.deepEqual(go({ stops: [{ name: "a", more: 1 }], other: 2 }), {
    type: "go",
    to: 1,
    fast: null,
    stops: [{ name: "a" }],
  });
});

test("a name nobody knows is passed over, one of the language's own too", () => {
  for (const data of [{ type: "come" }, { type: "constructor" }, { type: 1 }, null, "go", 3])
    assert.equal(checkedMessage(TABLE, data), null);
});

test("a wrong value is refused by its place", () => {
  const refused = (fields, place) =>
    assert.throws(
      () => go(fields),
      (error) => error instanceof WrongMessage && error.message.startsWith(place),
    );
  refused({ to: "1" }, "go.to");
  refused({ to: Number.NaN }, "go.to");
  refused({ fast: 1 }, "go.fast");
  refused({ stops: {} }, "go.stops");
  refused({ stops: [{ name: "a" }, { name: 2 }] }, "go.stops[1].name");
  refused({ stops: [{ name: "a" }, { name: "b" }, { name: "c" }] }, "go.stops has more than 2");
  refused({ stops: [{ name: "a".repeat(201) }] }, "go.stops[0].name");
});

test("a colour is six digits, and words are short texts", () => {
  const paint = (fields) => () => checkedMessage(TABLE, { type: "paint", names: [], ...fields });
  assert.doesNotThrow(paint({ colour: "#FF0000" }));
  assert.throws(paint({ colour: "red; background: url(x)" }));
  assert.throws(paint({ colour: "#ff0000", names: ["a", 1] }));
});

/** Two windows' ends: `hear(event)` is the browser's event at ours. */
function ends(options = {}) {
  const own = new EventTarget();
  const sent = [];
  const other = { postMessage: (data, origin) => sent.push({ data, origin }) };
  const heard = [];
  const wrong = [];
  const on = { go: (message) => heard.push(message.to) };
  const onWrong = (error) => wrong.push(error.message);
  const messages = new Messages({ own, other, hears: TABLE, on, onWrong, ...options });
  const hear = (fields, from = {}) =>
    own.dispatchEvent(
      Object.assign(new Event("message"), {
        source: other,
        origin: "https://one.example",
        data: { type: "go", to: 1, stops: [], ...fields },
        ...from,
      }),
    );
  return { messages, hear, heard, wrong, sent };
}

test("only the other window is heard, and only its origin", () => {
  const { hear, heard } = ends({ origin: "https://one.example" });
  hear({ to: 1 });
  hear({ to: 2 }, { source: {} });
  hear({ to: 3 }, { origin: "https://two.example" });
  assert.deepEqual(heard, [1]);
});

test("an origin not known yet is that of the first message", () => {
  const { messages, hear, heard, sent } = ends();
  messages.send("here");
  hear({ to: 1 });
  hear({ to: 2 }, { origin: "https://two.example" });
  messages.send("here");
  assert.deepEqual(heard, [1]);
  assert.deepEqual(
    sent.map((s) => s.origin),
    ["*", "https://one.example"],
  );
});

test("a wrong message is told and not obeyed", () => {
  const { hear, heard, wrong } = ends();
  hear({ to: null });
  assert.deepEqual(heard, []);
  assert.deepEqual(wrong, ["go.to is no number"]);
});

// What a page may send: of everything a structured clone can carry.
function anything(c, depth = 0) {
  const plain = [
    () => c(1000) - 500,
    () => "x".repeat(c(400)),
    () => null,
    () => undefined,
    () => c(2) === 1,
    () => [Number.NaN, 1e308, -0, 2 ** 60][c(4)],
    () => new ArrayBuffer(c(10)),
    () => new Map([["type", "seek"]]),
  ];
  const nested = [
    () => Array.from({ length: c(5) }, () => anything(c, depth + 1)),
    () => ({ id: anything(c, depth + 1), seconds: anything(c, depth + 1), type: "seek" }),
  ];
  const kinds = depth < 3 ? [...plain, ...nested] : plain;
  return kinds[c(kinds.length)]();
}

test("whatever comes is either as the table says or refused", () => {
  const c = chance(7);
  for (const table of [TO_PLAYER, FROM_PLAYER])
    for (const [type, fields] of Object.entries(table))
      for (let k = 0; k < 200; k++) {
        const data = { type };
        for (const name of Object.keys(fields)) data[name] = anything(c);
        try {
          const message = checkedMessage(table, data);
          assert.deepEqual(Object.keys(message), ["type", ...Object.keys(fields)]);
          assert.deepEqual(checkedMessage(table, message), message);
        } catch (error) {
          assert.ok(error instanceof WrongMessage, `${type}: ${error?.stack}`);
        }
      }
});
