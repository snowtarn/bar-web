import assert from "node:assert/strict";
import { test } from "node:test";
import { refuseStorage } from "../../shared/fake-storage.mjs";
import {
  RELEASE_MS,
  recordOf,
  rejoinOffer,
  rejoinPlan,
  rejoinStore,
  releaseWait,
  watches,
} from "./rejoin.mjs";

function storage() {
  const kept = new Map();
  return {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
  };
}

// A store on a clock the test moves.
function store() {
  const clock = { now: 1_000_000 };
  return { clock, kept: rejoinStore(storage(), () => clock.now) };
}

const running = { id: 5, running: true };
const room = { id: 5, running: false };

test("the battle kept is the user's, while recent", () => {
  const { clock, kept } = store();
  kept.save({ user: "me", battle: 5, kind: "player" });
  assert.equal(kept.pending("me")?.battle, 5);
  assert.equal(kept.pending("other"), null);
  clock.now += 31 * 60_000;
  assert.equal(kept.pending("me"), null);
});

test("forgotten when asked", () => {
  const { kept } = store();
  kept.save({ user: "me", battle: 5, kind: "spectate" });
  kept.forget();
  assert.equal(kept.pending("me"), null);
});

test("the battle's start stays known while the same battle is kept", () => {
  const { kept } = store();
  kept.save({ user: "me", battle: 5, kind: "spectate", startedAt: 400 });
  kept.save({ user: "me", battle: 5, kind: "spectate" });
  assert.equal(kept.pending("me")?.startedAt, 400);
  kept.save({ user: "me", battle: 6, kind: "spectate" });
  assert.equal(kept.pending("me")?.startedAt, undefined);
});

test("the engine joins once the server's reconnect time has passed since the page went", () => {
  const { clock, kept } = store();
  kept.save({ user: "me", battle: 5, kind: "player" });
  clock.now += 3_000;
  kept.left();
  const record = kept.pending("me");
  assert.equal(releaseWait(record, clock.now), RELEASE_MS);
  assert.equal(releaseWait(record, clock.now + 10_000), RELEASE_MS - 10_000);
  assert.equal(releaseWait(record, clock.now + 60_000), 0);
  assert.equal(releaseWait({ aliveAt: clock.now }, clock.now + 1_000), RELEASE_MS - 1_000);
});

test("the way back: the running game, the room again, or nothing", () => {
  assert.equal(rejoinPlan({ kind: "spectate" }, running), "rejoin");
  assert.equal(rejoinPlan({ kind: "player" }, running), "rejoin");
  assert.equal(rejoinPlan({ kind: "own" }, running), "rejoin");
  assert.equal(rejoinPlan({ kind: "room" }, running), "rejoin"); // it started meanwhile
  assert.equal(rejoinPlan({ kind: "room" }, room), "room");
  assert.equal(rejoinPlan({ kind: "spectate" }, room), null); // it ended
  assert.equal(rejoinPlan({ kind: "own" }, room), "room"); // our room's game ended: the room again
  assert.equal(rejoinPlan({ kind: "player" }, undefined), null); // gone
  assert.equal(rejoinPlan(null, running), null);
});

test("the record follows the lobby's state", () => {
  const battle = { id: 5, gameSeconds: 60 };
  const now = 100_000;
  assert.deepEqual(recordOf({ phase: "ready", kind: "spectate", battle }, null, now), {
    battle: 5,
    kind: "spectate",
    startedAt: 40_000,
  });
  assert.equal(recordOf({ phase: "room", kind: "join", battle: { id: 5 } })?.kind, "room");
  assert.equal(recordOf({ phase: "ready", kind: "join", battle: { id: 5 } })?.kind, "player");
  const watching = { phase: "ready", kind: "join", battle: { id: 5 }, room: { player: false } };
  assert.equal(recordOf(watching)?.kind, "spectate");
  assert.deepEqual(recordOf({ phase: "playing", kind: "create", owner: true, battle: { id: 5 } }), {
    battle: 5,
    kind: "own",
    owner: true,
  });
  const ours = { phase: "room", kind: "create", owner: true, battle: { id: 5 } };
  assert.deepEqual(recordOf(ours), { battle: 5, kind: "room", owner: true });
  const played = { battle: 5, kind: "own", owner: true };
  assert.deepEqual(recordOf({ phase: "ready", kind: "rejoin", battle: { id: 5 } }, played), played);
  const watched = { battle: 5, kind: "spectate" };
  assert.equal(
    recordOf({ phase: "ready", kind: "rejoin", battle: { id: 5 } }, watched)?.kind,
    "spectate",
  );
  const joined = { battle: 5, kind: "room" };
  assert.equal(
    recordOf({ phase: "ready", kind: "rejoin", battle: { id: 5 } }, joined)?.kind,
    "player",
  );
  assert.equal(recordOf({ phase: "idle", kind: "spectate", battle }), null);
  assert.equal(recordOf({ phase: "opening", kind: "create" }), null); // no battle yet
});

test("a join cut short leads back to the room", () => {
  const battle = { id: 5 };
  const ours = { battle: 5, kind: "room", owner: true };
  for (const phase of ["preparing", "joining"]) {
    assert.deepEqual(recordOf({ phase, kind: "join", battle }, ours), ours);
    assert.equal(recordOf({ phase, kind: "join", battle }, null)?.kind, "room");
  }
});

test("a spectator of a room comes back to it as one, also when its game runs", () => {
  const battle = { id: 5 };
  const watched = { battle: 5, kind: "room", spectator: true };
  const onTheWay = { phase: "preparing", kind: "join", battle, spectator: true };
  assert.deepEqual(recordOf(onTheWay, null), watched);
  const inRoom = { phase: "room", kind: "join", battle, room: { player: false } };
  assert.deepEqual(recordOf(inRoom, null), watched);
  assert.equal(rejoinPlan(watched, running), "room");
});

test("a spectator who took a seat in the room comes back as a player", () => {
  const seated = { phase: "room", kind: "join", battle: { id: 5 }, spectator: true };
  assert.deepEqual(recordOf({ ...seated, room: { player: true } }, null), {
    battle: 5,
    kind: "room",
  });
});

test("another battle's record says nothing of this one", () => {
  const kept = { battle: 4, kind: "own", owner: true };
  const joined = recordOf({ phase: "room", kind: "join", battle: { id: 5 } }, kept);
  assert.deepEqual(joined, { battle: 5, kind: "room" });
});

test("a running game or a room is offered after a login, never joined; an ended one is not", () => {
  const battle = { title: "8v8" };
  assert.equal(rejoinOffer("rejoin", battle).action, "Back into the game");
  assert.match(rejoinOffer("rejoin", battle).text, /8v8, which is still running/);
  assert.equal(rejoinOffer("room", battle).action, "Back to the room");
  assert.equal(rejoinOffer(null, battle), null);
});

test("with blocked site data the battle is kept for the page", (t) => {
  refuseStorage(t);
  const kept = rejoinStore();
  kept.save({ user: "Ann", battle: 5, kind: "player" });
  assert.equal(kept.pending("Ann").battle, 5);
  kept.forget();
});

test("we watch a battle asked to be watched, and a room joined as a spectator", () => {
  assert.equal(watches({ kind: "spectate" }), true);
  assert.equal(watches({ kind: "join", spectator: true }), true);
  assert.equal(watches({ kind: "join", room: { player: false } }), true);
  assert.equal(watches({ kind: "join", room: { player: true } }), false);
  assert.equal(watches({ kind: "join" }), false);
  assert.equal(watches(null), false);
});
