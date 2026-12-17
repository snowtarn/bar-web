import assert from "node:assert/strict";
import { test } from "node:test";
import { parseVoteChoice, parseVoteLine, Votes } from "./votes.ts";

function eventOf(text: string) {
  const event = parseVoteLine(text);
  if (!event) throw new Error(`no vote event in ${text}`);
  return event;
}

// Lines as SPADS says them in a room (names changed).
const CALLED = '* lebel called a vote for command "resign lebel TEAM" [!vote y, !vote n, !vote b]';
const PROGRESS = '* Vote in progress: "resign lebel TEAM" [y:2/6, n:0/3] (56s remaining)';
const MAP_PROGRESS = '* Vote in progress: "set map DSDR 4.0" [y:1/2, n:0/1(2)] (25s remaining)';

test("a called vote names who called it and the command", () => {
  assert.deepEqual(parseVoteLine(CALLED), {
    kind: "called",
    caller: "lebel",
    command: "resign lebel TEAM",
  });
});

test("progress gives the counts, what each side needs and the time left", () => {
  assert.deepEqual(parseVoteLine(PROGRESS), {
    kind: "progress",
    command: "resign lebel TEAM",
    yes: 2,
    yesNeeded: 6,
    no: 0,
    noNeeded: 3,
    secondsLeft: 56,
  });
  assert.equal(parseVoteLine(MAP_PROGRESS)?.kind, "progress");
});

test("the ends of a vote", () => {
  const passed = '* Vote for command "forcestart" passed.';
  const failed = '* Vote for command "set map X" failed (delay expired, away vote mode activated).';
  assert.deepEqual(parseVoteLine(passed), { kind: "ended", command: "forcestart", passed: true });
  assert.deepEqual(parseVoteLine(failed), { kind: "ended", command: "set map X", passed: false });
  assert.equal(parseVoteLine("* Vote cancelled by lebel")?.kind, "cancelled");
  assert.equal(
    parseVoteLine('* Cancelling "set map X" vote (command executed directly by boss)')?.kind,
    "cancelled",
  );
});

test("other lines are no vote", () => {
  assert.equal(parseVoteLine("* Awaiting following vote(s): a,b"), undefined);
  assert.equal(parseVoteLine("* 7 users allowed to vote."), undefined);
  assert.equal(parseVoteLine("hello"), undefined);
});

test("vote choices in the room's words", () => {
  assert.deepEqual(["!vote y", "!vote n", "!vote b", "!y", "!blank", "hi"].map(parseVoteChoice), [
    "yes",
    "no",
    "blank",
    "yes",
    "blank",
    undefined,
  ]);
});

test("a vote starts with its caller's yes, follows the progress, and ends", () => {
  const votes = new Votes();
  const event = (text: string) => votes.apply(eventOf(text), "lebel", 1000);
  event(CALLED);
  assert.deepEqual([votes.current()?.yes, votes.current()?.mine], [1, "yes"]);
  event(PROGRESS);
  assert.deepEqual(
    [votes.current()?.caller, votes.current()?.yes, votes.current()?.secondsLeft],
    ["lebel", 2, 56],
  );
  votes.voted("no");
  assert.equal(votes.current()?.mine, "no");
  event('* Vote for command "resign lebel TEAM" passed.');
  assert.equal(votes.current(), undefined);
  assert.equal(votes.last()?.result, "passed");
});

test("a vote seen only from its progress (we joined late) is kept without a caller", () => {
  const votes = new Votes();
  votes.apply(eventOf(PROGRESS), "me", 5);
  assert.deepEqual([votes.current()?.caller, votes.current()?.yesNeeded], ["", 6]);
});
