import assert from "node:assert/strict";
import { test } from "node:test";
import { createGameFrame } from "./game-frame.mjs";

// Just enough of a window for the frame: a document whose elements can be appended and removed
// (also the global one, which ui/dom.mjs makes elements with).
function fakeHost() {
  const body = { children: [], append: (e) => body.children.push(e) };
  const createElement = (tag) => {
    const e = { tag, dataset: {}, append: () => {}, focus: () => {} };
    e.setAttribute = (k, v) => {
      e[k] = v;
    };
    e.remove = () => body.children.splice(body.children.indexOf(e), 1);
    for (const key of ["id", "src", "title", "allow"]) e[key] = "";
    return e;
  };
  globalThis.document = { body, createElement, documentElement: { dataset: {} } };
  return { document: globalThis.document };
}

test("the frame hands the game over, hears the engine connect and goes back", () => {
  const host = fakeHost();
  let back = 0;
  const frame = createGameFrame(() => back++, { release: "AAAAAAAA", host });
  const lobby = { state: async () => ({}), leave: async () => ({}) };
  frame.open("/skirmish?net=parent&play=1", { socket: "wss://r/game" }, lobby);
  assert.equal(host.document.body.children[0].src, "/skirmish?net=parent&play=1");
  assert.equal(host.barOnline.game.socket, "wss://r/game");
  assert.equal(host.barOnline.lobby, lobby);
  assert.equal(host.barOnline.release, "AAAAAAAA");
  assert.equal(frame.connected(), false);
  host.barOnline.engineConnected();
  assert.equal(frame.connected(), true);
  host.barOnline.back();
  assert.equal(back, 1);
  assert.equal(frame.connected(), false, "a closed frame has no engine");
  assert.equal(host.document.body.children.length, 0);
  assert.equal(host.barOnline, undefined);
});

test("the page is marked while the frame is open, so that its header does not cover the game", () => {
  const host = fakeHost();
  const { dataset } = host.document.documentElement;
  const frame = createGameFrame(() => {}, { host });
  frame.open("/skirmish", {}, {});
  assert.ok("gameFrame" in dataset);
  frame.close();
  assert.ok(!("gameFrame" in dataset));
});
