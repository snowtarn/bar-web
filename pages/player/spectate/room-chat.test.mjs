import assert from "node:assert/strict";
import { test } from "node:test";
import { lineClass, shownText } from "./room-chat.mjs";

test("the host's lines are shown without the action's star", () => {
  assert.equal(shownText({ user: "Host", text: "* Hi me!", host: true }), "Hi me!");
  assert.equal(shownText({ user: "a", text: "* waves", host: false }), "* waves");
});

test("a line's class: the host's set apart, ours marked, actions", () => {
  const line = (user, extra = {}) => ({ user, text: "x", ex: false, host: false, ...extra });
  assert.equal(lineClass(line("Host[EU1][3]", { host: true, ex: true }), "me"), "host");
  assert.equal(lineClass(line("me"), "me"), "mine");
  assert.equal(lineClass(line("alice"), "me"), "player");
  assert.equal(lineClass(line("alice", { ex: true }), "me"), "player action");
});
