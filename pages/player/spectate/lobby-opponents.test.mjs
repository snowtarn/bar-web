import assert from "node:assert/strict";
import { test } from "node:test";
import { lobbyRequest, opponentsOf, withOpponents } from "./lobby-opponents.mjs";

const ai = (name, kind, profile) => ({
  name,
  kind: "ai",
  ai: kind,
  ...(profile ? { profile } : {}),
});

test("the opponents on offer are those of the AI kinds the site runs", () => {
  assert.deepEqual(opponentsOf(["SimpleAI"]), ["simpleai"]);
  assert.deepEqual(opponentsOf(["SimpleAI", "BARb"]), [
    "simpleai",
    "barb-easy",
    "barb-medium",
    "barb-hard",
    "barb-expert",
  ]);
});

test("a room's AIs show as the opponent their kind and profile play", () => {
  const room = {
    members: [
      { name: "me", kind: "player" },
      ai("SimpleAI1", "SimpleAI"),
      ai("BARb1", "BARb", "hard_aggressive"),
      ai("BARb2", "BARb"),
      ai("BARb3", "BARb", "porc"),
    ],
  };
  const shown = withOpponents(room, ["SimpleAI", "BARb"]);
  assert.deepEqual(
    shown.members.map((m) => m.opponent),
    [undefined, "simpleai", "barb-expert", undefined, undefined],
  );
  assert.equal(shown.ais.length, 5);
  assert.equal(withOpponents(undefined, ["BARb"]), undefined);
});

test("an opponent asked for is the AI kind and profile it plays", () => {
  assert.deepEqual(lobbyRequest({ kind: "add-ai", ai: "barb-hard", ally: 1 }), {
    kind: "add-ai",
    ai: "BARb",
    profile: "hard",
    ally: 1,
  });
  assert.deepEqual(lobbyRequest({ kind: "set-ai", name: "BARb1", ai: "simpleai" }), {
    kind: "set-ai",
    name: "BARb1",
    ai: "SimpleAI",
  });
  assert.throws(() => lobbyRequest({ kind: "add-ai", ai: "BARb", ally: 1 }), /no AI/);
});

test("other changes, and a faction alone, go as they are", () => {
  const faction = { kind: "set-ai", name: "BARb1", faction: "Cortex" };
  assert.equal(lobbyRequest(faction), faction);
  const move = { kind: "move-ai", name: "BARb1", ally: 0 };
  assert.equal(lobbyRequest(move), move);
});
