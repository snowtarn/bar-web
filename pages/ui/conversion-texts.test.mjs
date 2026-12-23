import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canTryAgain,
  estimateText,
  failureText,
  reasonOf,
  refusalText,
  waitingNote,
} from "./conversion-texts.mjs";

const MINUTE = 60_000;

// A replay told to take ten minutes, `passed` of them over when the page was answered at 0.
const waiting = (passed = 0) => ({
  leftMs: (10 - passed) * MINUTE,
  waitedMs: passed * MINUTE,
  expectedMs: 10 * MINUTE,
  answeredAt: 0,
});

const left = (minutes) => estimateText({ ...waiting(), leftMs: minutes * MINUTE }, 0);

test("the time left is rounded up", () => {
  assert.equal(left(5.2), "Ready in about 6 minutes");
  assert.equal(left(1), "Ready in about 1 minute");
  assert.equal(left(10.5), "Ready in about 11 minutes");
  assert.equal(left(21), "Ready in about 25 minutes");
  assert.equal(left(90), "Ready in about 90 minutes");
  assert.equal(left(91), "Ready in about 2 hours");
});

test("it counts down between two answers, and stops at any moment now", () => {
  assert.equal(estimateText(waiting(4), 2 * MINUTE), "Ready in about 4 minutes");
  assert.equal(estimateText(waiting(9.5), 0), "Ready any moment now");
  assert.equal(estimateText(waiting(9), 11 * MINUTE), "Ready any moment now");
});

test("past twice the estimate it is late", () => {
  assert.equal(estimateText(waiting(19), 1.1 * MINUTE), "This takes longer than expected");
  assert.match(waitingNote(waiting(21), 0), /something went wrong/);
  assert.match(waitingNote(waiting(1), 0), /starts here by itself/);
});

test("a refusal names its number, and only a passing one can be tried again", () => {
  assert.match(refusalText({ error: "too_short", limit: 5 }), /at least 5 minutes/);
  assert.match(refusalText({ error: "queue_full" }), /Try again later/);
  assert.equal(canTryAgain({ error: "queue_full" }), false);
  assert.equal(canTryAgain({ error: "bar_unanswered" }), true);
});

test("a failed conversion says why, or that it failed", () => {
  assert.match(failureText("too_long"), /too long/);
  for (const reason of ["failed", "toString", undefined])
    assert.equal(failureText(reason), "This replay could not be prepared.");
});

test("a reason the page does not know is a failure", () => {
  assert.equal(reasonOf({ error: "origin" }), "failed");
  assert.match(refusalText({ error: "toString" }), /did not get through/);
  assert.equal(canTryAgain({ error: "origin" }), true);
});

test("a site that failed does not blame the visitor's connection", () => {
  assert.match(refusalText({ error: "unavailable" }), /This site could not take the request/);
  assert.equal(canTryAgain({ error: "unavailable" }), true);
});
