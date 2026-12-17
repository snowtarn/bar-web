import assert from "node:assert/strict";
import { test } from "node:test";
import { leaveOnGone } from "./page-gone.mjs";

const recorder = () => {
  const calls = [];
  return {
    calls,
    rejoins: { left: () => calls.push("left") },
    lobby: { logout: () => calls.push("logout") },
  };
};

test("a page that goes keeps its battle and leaves the lobby", () => {
  const { calls, rejoins, lobby } = recorder();
  leaveOnGone(rejoins, lobby);
  assert.deepEqual(calls, ["left", "logout"]);
});

test("a page that goes before a login keeps its battle and throws nothing", () => {
  const { calls, rejoins } = recorder();
  leaveOnGone(rejoins, null);
  assert.deepEqual(calls, ["left"]);
});
