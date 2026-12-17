import assert from "node:assert/strict";
import { test } from "node:test";
import {
  battleStatus,
  isClusterManager,
  parseSaid,
  parseUser,
  privateHostAnswer,
  SPECTATOR_STATUS,
} from "./protocol.ts";

test("a spectator's status is only the sync bit", () => {
  assert.equal(SPECTATOR_STATUS, String(1 << 22));
});

test("a ready player on team 0, ally team 0", () => {
  assert.equal(
    battleStatus({ ready: true, team: 0, ally: 0, player: true }),
    String(2 + 1024 + (1 << 22)),
  );
});

test("an AI on team 1, ally team 1", () => {
  assert.equal(
    battleStatus({ ready: true, team: 1, ally: 1, player: true }),
    String(2 + 4 + 64 + 1024 + (1 << 22)),
  );
});

test("said lines split into the user and the message", () => {
  assert.deepEqual(parseSaid("Host[EU1] Hello there you"), {
    user: "Host[EU1]",
    message: "Hello there you",
  });
  assert.deepEqual(parseSaid("someone"), { user: "someone", message: "" });
  assert.deepEqual(parseSaid(""), { user: "", message: "" });
});

test("ADDUSER gives the name", () => {
  assert.equal(parseUser("Host[EU1] ?? 0 1234 SPADS").name, "Host[EU1]");
});

test("a manager's answer that starts an instance names it and its password", () => {
  const message =
    "Starting a new private instance in Host[EU1] cluster (name=Host[EU1][005], password=abcd)";
  assert.deepEqual(privateHostAnswer(message), { instance: "Host[EU1][005]", password: "abcd" });
});

test("a manager's answer about an existing instance has no password", () => {
  assert.deepEqual(
    privateHostAnswer("There is already a private host created for you: Host[EU1][007]"),
    {
      instance: "Host[EU1][007]",
    },
  );
});

test("other messages are no answer", () => {
  assert.equal(privateHostAnswer("Unknown command"), undefined);
});

test("cluster managers by region, not their instances", () => {
  assert.equal(isClusterManager("Host[EU12]", "EU"), true);
  assert.equal(isClusterManager("Host[EU1][003]", "EU"), false);
  assert.equal(isClusterManager("Host[US1]", "EU"), false);
});
