import assert from "node:assert/strict";
import { test } from "node:test";
import { messageParts } from "./phone-chat.mjs";

test("a message shows who said it and, when not to all, to whom", () => {
  const said = { from: "Amy", role: "player", audience: "allies", text: "mex left" };
  assert.deepEqual(messageParts(said), { who: "Amy", to: "to allies", text: "mex left" });
  assert.equal(messageParts({ ...said, audience: "all" }).to, "");
  assert.equal(messageParts({ ...said, role: "spectator" }).who, "Amy (spectator)");
  assert.equal(messageParts({ ...said, from: null, role: "server" }).who, "Server");
});
