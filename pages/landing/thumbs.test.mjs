import assert from "node:assert/strict";
import { test } from "node:test";
import { firstRowCount, startPictures } from "./thumbs.mjs";

test("the first row is the cards that share the first card's top", () => {
  assert.equal(firstRowCount([0, 0, 0, 0, 380, 380]), 4);
  assert.equal(firstRowCount([0, 380, 760]), 1);
});

test("a list of one row, or none, is all first row", () => {
  assert.equal(firstRowCount([0, 0]), 2);
  assert.equal(firstRowCount([]), 0);
});

// A card with one picture; `top` is its row.
function cardAt(top, name) {
  const listeners = {};
  const picture = {
    dataset: { src: `/${name}.png` },
    src: "",
    complete: false,
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    load: () => {
      picture.complete = true;
      listeners.load();
    },
  };
  return { offsetTop: top, picture, querySelectorAll: () => [picture] };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the first row gets its pictures at once, raised; the rest waits for them", async () => {
  const [a, b, c] = [cardAt(0, "a"), cardAt(0, "b"), cardAt(380, "c")];
  startPictures([a, b, c], { first: true, wait: 10_000 });
  assert.deepEqual([a.picture.src, b.picture.src, c.picture.src], ["/a.png", "/b.png", ""]);
  assert.equal(a.picture.fetchPriority, "high");
  a.picture.load();
  await tick();
  assert.equal(c.picture.src, "");
  b.picture.load();
  await tick();
  assert.equal(c.picture.src, "/c.png");
});

test("the rest gets its pictures after the timeout when the first row is slow", async () => {
  const [a, b] = [cardAt(0, "a"), cardAt(380, "b")];
  startPictures([a, b], { first: true, wait: 5 });
  assert.equal(b.picture.src, "");
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(b.picture.src, "/b.png");
});

test("later cards are given their pictures once the first row is done", async () => {
  startPictures([cardAt(0, "a")], { first: true, wait: 0 });
  const later = cardAt(760, "z");
  startPictures([later], { first: false });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(later.picture.src, "/z.png");
});
