import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWER_FRAMES, createViewLink } from "./view-link.mjs";

// Teams 0 and 1 are ally team 0; team 2 is ally team 1.
const ALLY = [0, 0, 1];

function linked() {
  const log = { fog: -1, sent: [], set: [] };
  const page = {
    fog: () => log.fog,
    setFog: (a) => {
      log.fog = a;
      log.set.push(a);
    },
    allyTeamOf: (team) => ALLY[team],
    firstTeamOf: (a) => ALLY.indexOf(a),
  };
  const link = createViewLink({ page, send: (team) => log.sent.push(team) });
  return { link, log };
}

test("the engine's team at the start changes nothing", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  link.tick();
  assert.deepEqual([log.fog, log.sent], [-1, []]);
});

test("BAR's switch to another team shows that team's fog", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  link.engineTeam(2);
  assert.deepEqual([log.fog, log.sent], [1, []]);
});

test("BAR's switch within the fog's ally team changes nothing", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  log.fog = 0;
  link.tick();
  link.engineTeam(1);
  assert.deepEqual([log.set, log.sent], [[], []]);
});

test("the page's fog on another team sends specteam for that team's first team", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  log.fog = 1;
  link.tick();
  assert.deepEqual(log.sent, [2]);
});

test("the answer to the page's request is not taken for BAR's switch", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  log.fog = 1;
  link.tick();
  log.fog = 0; // the user chose again before the engine answered
  link.engineTeam(2);
  assert.deepEqual(log.set, []);
});

test("an unanswered request stops holding BAR's switches back", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  log.fog = 1;
  link.tick();
  for (let i = 0; i < ANSWER_FRAMES; i++) link.tick();
  link.engineTeam(1);
  assert.deepEqual(log.set, [0]);
});

test("everything shown (no fog) sends nothing", () => {
  const { link, log } = linked();
  link.engineTeam(0);
  log.fog = 1;
  link.tick();
  log.fog = -1;
  link.tick();
  assert.deepEqual(log.sent, [2]);
});
