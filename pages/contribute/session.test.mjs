import assert from "node:assert/strict";
import { test } from "node:test";
import { Refused } from "./api.mjs";
import { GameFailed } from "./game-failed.mjs";
import { Session } from "./session.mjs";

const GAME = { id: "a1", claim: "c1" };
const claimed = { game: GAME, renewSeconds: 120 };

// A session whose site answers claim with `claims` in turn, then that it blocks this browser.
function session({ claims = [claimed], play = async () => ({ record: 1 }), ...options } = {}) {
  const calls = [];
  const states = [];
  const answers = [...claims];
  const api = {
    async claim() {
      calls.push("claim");
      const answer = answers.shift() ?? new Refused(403, { error: "blocked" });
      if (answer instanceof Error) throw answer;
      return answer;
    },
    renew: async () => {},
    giveBack: async (claim) => calls.push(`return ${claim}`),
    finish: async (_claim, { state, reason }) => calls.push(reason ? `${state} ${reason}` : state),
  };
  const it = new Session({
    api,
    join: async ({ anew }) => anew && calls.push("join"),
    wanted: {},
    play,
    reload: () => 3600,
    onState: ({ state }) => states.push(state),
    onFinished: ({ id }) => calls.push(`finished ${id}`),
    wait: async (seconds) => calls.push(`wait ${seconds}`),
    ...options,
  });
  return { it, calls, states };
}

// A game that goes on until it is ended.
const endless = ({ signal }) =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

const working = (it) => ({
  play: (options) => {
    queueMicrotask(it);
    return endless(options);
  },
});

test("games are recorded one after the other until the site says stop", async () => {
  const { it, calls, states } = session({ claims: [claimed, claimed] });
  assert.equal(await it.run(), "blocked");
  assert.deepEqual(calls, [
    "claim",
    "done",
    "finished a1",
    "claim",
    "done",
    "finished a1",
    "claim",
  ]);
  assert.equal(states.at(-1), "stopped");
});

test("a stop gives the game back at once and ends the session", async () => {
  const { it, calls } = session(working(() => it.stop()));
  assert.equal(await it.run(), null);
  assert.deepEqual(calls, ["claim", "return c1"]);
});

test("a tab put to sleep gives the game back and goes on afterwards", async () => {
  const { it, calls } = session(working(() => it.dropGame()));
  await it.run();
  assert.deepEqual(calls, ["claim", "return c1", "claim"]);
});

test("a failed game is told with its reason and is not given back too", async () => {
  const play = async () => {
    throw new GameFailed("desync");
  };
  const { it, calls } = session({ play });
  await it.run();
  assert.deepEqual(calls, ["claim", "failed desync", "claim"]);
});

test("without a game it asks again when the site says", async () => {
  const { it, calls, states } = session({ claims: [{ game: null, askAgainSeconds: 300 }] });
  await it.run();
  assert.deepEqual(calls, ["claim", "wait 300", "claim"]);
  assert.ok(states.includes("waiting"));
});

test("an unknown token is replaced, another version brings a newer page", async () => {
  const unknown = new Refused(401, { error: "unknown" });
  const version = new Refused(409, { error: "version" });
  const { it, calls } = session({ claims: [unknown, version] });
  await it.run();
  assert.deepEqual(calls, ["claim", "join", "claim", "wait 3600", "claim"]);
});

test("a stop ends a wait", async () => {
  const { it } = session({ claims: [{ game: null, askAgainSeconds: 300 }], wait: undefined });
  setTimeout(() => it.stop(), 5);
  assert.equal(await it.run(), null);
});
