// The room view's small pure parts: the team colours, the bar's summary, the minimap's file and
// level, and the preview's password.
import assert from "node:assert/strict";
import { test } from "node:test";
import { summaryText } from "./room-bar.mjs";
import { levelPicture, loadPicture, minimapUrl } from "./room-minimap.mjs";
import { factsOf, teamColour } from "./room-teams.mjs";
import { asksPassword, passwordGiven } from "./room-view.mjs";
import { placeChoices } from "./room-you.mjs";

test("team colours repeat after the eighth", () => {
  assert.equal(teamColour(0), teamColour(8));
  assert.notEqual(teamColour(0), teamColour(1));
});

test("the bar's summary counts players (AIs too) and watchers, and says locked", () => {
  const members = [{ kind: "host" }, { kind: "player" }, { kind: "ai" }, { kind: "spectator" }];
  assert.equal(summaryText({ members, settings: {} }), "2 players · 1 watcher");
  assert.equal(
    summaryText({ members, settings: { locked: "locked" } }),
    "2 players · 1 watcher · locked",
  );
});

test("a map's minimap file is named as its archive", () => {
  assert.equal(
    minimapUrl("Isidis Crack 1.1", "https://bucket/content/"),
    "https://bucket/content/maps/isidis_crack_1.1.minimap",
  );
});

test("the 256 px level is decoded from its bytes; too few bytes give none", () => {
  const picture = levelPicture(new Uint8Array((256 * 256) / 2));
  assert.deepEqual(
    [picture?.width, picture?.height, picture?.data.length],
    [256, 256, 256 * 256 * 4],
  );
  assert.equal(levelPicture(new Uint8Array(100)), null);
});

test("a map's picture comes from a range of its file, and none when the bucket has none", async () => {
  const level = new Uint8Array((256 * 256) / 2);
  const asked = [];
  const served = async (_url, init) => {
    asked.push(init.headers.range);
    return { ok: true, status: 206, arrayBuffer: async () => level.buffer };
  };
  assert.equal((await loadPicture("Some Map", served))?.width, 256);
  assert.match(asked[0], /^bytes=655360-688127$/);
  assert.equal(await loadPicture("Some Map", async () => ({ ok: false, status: 404 })), null);
  assert.equal(
    await loadPicture("Some Map", async () => {
      throw new Error("offline");
    }),
    null,
  );
});

test("a passworded room asks for its password, our own room does not", () => {
  assert.equal(asksPassword({ passworded: true }), true);
  assert.equal(asksPassword({ passworded: true, ours: true }), false);
  assert.equal(asksPassword({ passworded: false }), false);
});

test("a way in waits for a needed password, and passes it on", () => {
  assert.equal(passwordGiven(true, ""), null);
  assert.equal(passwordGiven(true, "pw"), "pw");
  assert.equal(passwordGiven(false, "typed anyway"), undefined);
});

test("a player's facts name its faction in any room, a watcher's do not", () => {
  assert.equal(factsOf({ kind: "player", faction: "Cortex", boss: true }), "host · Cortex");
  assert.equal(factsOf({ kind: "spectator", faction: "Cortex" }), "");
});

test("a friend's facts end with its ping, and a strange one is not shown", () => {
  const friend = { kind: "player", faction: "Armada" };
  assert.equal(factsOf({ ...friend, ping: 72 }), "Armada · ping 72 ms");
  assert.equal(factsOf({ kind: "spectator", ping: 72 }), "ping 72 ms");
  assert.equal(factsOf({ ...friend, ping: "<b>" }), "Armada");
});

test("an AI's facts say its difficulty", () => {
  assert.equal(
    factsOf({ kind: "ai", opponent: "barb-hard", faction: "Cortex" }),
    "Hard AI · Cortex",
  );
});

test("Play's room of one offers no Watching", () => {
  const room = { me: "me", members: [{ name: "me", kind: "player", ally: 0 }], solo: true };
  assert.ok(!placeChoices(room).some((c) => c.value === "watch"));
  assert.ok(placeChoices({ ...room, solo: false }).some((c) => c.value === "watch"));
});
