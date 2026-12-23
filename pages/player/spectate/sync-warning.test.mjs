import assert from "node:assert/strict";
import { test } from "node:test";
import { clientScript } from "./link-room.mjs";
import { isOurs, playerNameOf, syncErrorOf, warningText } from "./sync-warning.mjs";

const LINE =
  "\x1b[90m[t=00:02:31.000000][f=0004512] \x1b[39mSync error for alice, bob in frame 4500 (got 1a2b, correct is 3c4d)";

test("a sync error line names its players and frame", () => {
  assert.deepEqual(syncErrorOf(LINE), {
    players: ["alice", "bob"],
    frame: 4500,
    got: "1a2b",
    correct: "3c4d",
  });
  assert.equal(syncErrorOf("[f=1] alice: gg"), null);
});

test("the same words in chat are no sync error", () => {
  const text = "Sync error for bob in frame 9 (got 1, correct is 2)";
  for (const label of ["<carol> ", "[carol] ", "> ", "<carol> Allies: "])
    assert.equal(syncErrorOf(`[t=00:00:01.0][f=0000009] ${label}${text}`), null, label);
  assert.notEqual(syncErrorOf(`[t=00:00:01.0][f=0000009] ${text}`), null);
});

test("our name comes from the start script", () => {
  const script = "[GAME]\n{\n\tHostIP=1.2.3.4;\n\tMyPlayerName=alice;\n\tMyPasswd=x;\n}\n";
  assert.equal(playerNameOf(script), "alice");
  assert.equal(playerNameOf(clientScript({ name: "amy", password: "x" })), "amy");
  assert.equal(playerNameOf("[GAME]{}"), null);
});

test("an error is ours when it names us, or when we do not know our name", () => {
  const error = syncErrorOf(LINE);
  assert.ok(isOurs(error, "bob"));
  assert.ok(!isOurs(error, "carol"));
  assert.ok(isOurs(error, null));
});

test("the warning says the frame", () => {
  assert.match(warningText(syncErrorOf(LINE)), /frame 4500/);
});
