import assert from "node:assert/strict";
import { test } from "node:test";
import { DomWriter } from "./dom.mjs";

// An element stand-in that counts the writes to its text and style.
function counted() {
  const writes = [];
  const style = new Proxy(
    {},
    {
      set: (_, key, value) => {
        writes.push(`${key}=${value}`);
        return true;
      },
    },
  );
  const el = { style, writes };
  Object.defineProperty(el, "textContent", { set: (value) => writes.push(`text=${value}`) });
  return el;
}

test("text is written only when it changes", () => {
  const writer = new DomWriter();
  const el = counted();
  assert.equal(writer.text(el, "0:01"), true);
  assert.equal(writer.text(el, "0:01"), false);
  assert.equal(writer.text(el, "0:02"), true);
  assert.deepEqual(el.writes, ["text=0:01", "text=0:02"]);
});

test("style properties are tracked one by one", () => {
  const writer = new DomWriter();
  const el = counted();
  writer.style(el, "width", "10%");
  writer.style(el, "left", "10%");
  writer.style(el, "width", "10%");
  assert.deepEqual(el.writes, ["width=10%", "left=10%"]);
});

test("a title is written only when it changes", () => {
  const writer = new DomWriter();
  const el = {};
  assert.deepEqual([writer.title(el, "Players"), writer.title(el, "Players")], [true, false]);
  assert.equal(el.title, "Players");
});

test("elements are tracked apart", () => {
  const writer = new DomWriter();
  const [a, b] = [counted(), counted()];
  writer.text(a, "x");
  writer.text(b, "x");
  assert.deepEqual([a.writes, b.writes], [["text=x"], ["text=x"]]);
});
