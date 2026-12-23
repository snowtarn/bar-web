import assert from "node:assert/strict";
import { test } from "node:test";
import { createTabSign, signArrivals, signOpponent } from "./tab-sign.mjs";

function tab(visibilityState = "hidden") {
  const doc = new EventTarget();
  const turn = (state) => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  return Object.assign(doc, { title: "Open games", visibilityState, turn });
}

const roomOf = (...names) => ({
  me: "amy",
  members: [
    { name: "amy", kind: "player" },
    { name: "BARb1", kind: "ai" },
    ...names.map((name) => ({ name, kind: "player" })),
  ],
});

test("a hidden tab's title carries the sign until the page is seen", () => {
  const doc = tab();
  const sign = createTabSign(doc);
  sign.show("Bo joined");
  sign.show("Cy joined");
  assert.equal(doc.title, "Cy joined · Open games");
  doc.turn("visible");
  assert.equal(doc.title, "Open games");
});

test("a page that is seen gets no sign", () => {
  const doc = tab("visible");
  createTabSign(doc).show("Bo joined");
  assert.equal(doc.title, "Open games");
});

test("a room signs who joined, not an AI, and no longer once everyone left", () => {
  const doc = tab();
  const changed = signArrivals(createTabSign(doc));
  changed(roomOf());
  assert.equal(doc.title, "Open games");
  changed(roomOf("bo"));
  assert.equal(doc.title, "bo joined · Open games");
  changed(roomOf());
  assert.equal(doc.title, "Open games");
});

test("a quick match signs its opponent, through the start, unless they leave before it", () => {
  const doc = tab();
  const drawn = signOpponent(createTabSign(doc));
  const titleAt = (phase) => {
    drawn({ phase });
    return doc.title;
  };
  assert.equal(titleAt("looking"), "Open games");
  assert.equal(titleAt("starting"), "Opponent found · Open games");
  assert.equal(titleAt("looking"), "Open games");
  titleAt("starting");
  assert.equal(titleAt("playing"), "Opponent found · Open games");
});
