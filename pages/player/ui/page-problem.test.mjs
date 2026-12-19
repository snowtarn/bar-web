import assert from "node:assert/strict";
import { test } from "node:test";
import { AddressRefused } from "../../shared/own-address.mjs";
import { ACTIONS, HttpError } from "../../ui/problems.mjs";
import {
  anywayAddress,
  PageProblem,
  problemFor,
  refusalProblem,
  triedAnyway,
} from "./page-problem.mjs";

const HOME = "https://bar.example/pages/landing/";
const reload = () => {};
const labels = (problem, home = HOME) =>
  problemFor(problem, { home, reload }).actions.map((a) => a.label);

test("a missing replay leads back to the list", () => {
  const card = problemFor(new PageProblem("missing"), { home: HOME, reload });
  assert.equal(card.title, "This replay is not here");
  assert.deepEqual(card.actions, [{ label: ACTIONS.home, href: HOME }]);
});

test("a failed load offers to try again first, then the list", () => {
  const failed = new PageProblem("failed", { cause: new HttpError("/m.json", 503) });
  assert.deepEqual(labels(failed), [ACTIONS.retry, ACTIONS.home]);
  assert.match(problemFor(failed, { home: HOME, reload }).text, /HTTP 503/);
});

test("a site without a landing page still offers to try again", () => {
  assert.deepEqual(labels(new PageProblem("damaged"), null), [ACTIONS.retry]);
});

test("a lost graphics device offers a reload; the engine's problems lead to recorded replays", () => {
  assert.deepEqual(labels(new PageProblem("gpuLost")), [ACTIONS.reload]);
  const missing = new PageProblem("engineMissing", {
    detail: "Engine replays need a device with more memory",
  });
  assert.equal(problemFor(missing, { home: HOME, reload }).title, missing.detail);
  assert.deepEqual(labels(missing), [ACTIONS.recorded]);
  const failed = new PageProblem("engineFailed", {
    cause: new Error("boom"),
    detail: "downloading",
  });
  assert.match(problemFor(failed, { home: HOME, reload }).text, /while downloading: boom/);
});

test("a refused device can try anyway, after the way to recorded replays", () => {
  const anyway = anywayAddress("https://bar.example/play?map=x");
  const missing = new PageProblem("skirmishMissing", { detail: "A skirmish needs more" });
  const card = problemFor(missing, { home: HOME, reload, anyway });
  assert.deepEqual(card.actions, [
    { label: ACTIONS.recorded, href: HOME },
    { label: ACTIONS.anyway, href: "https://bar.example/play?map=x&anyway=1" },
  ]);
  assert.equal(triedAnyway(new URL(anyway).searchParams), true);
});

test("a refused address leads back to the list and says nothing was loaded", () => {
  const problem = refusalProblem(new AddressRefused("rec=", "the origin https://evil.example"));
  assert.equal(problem.kind, "refused");
  const card = problemFor(problem, { home: HOME, reload });
  assert.match(card.text, /nothing was loaded/);
  assert.deepEqual(card.actions, [{ label: ACTIONS.home, href: HOME }]);
  const other = new Error("x");
  assert.equal(refusalProblem(other), other);
});

test("a problem from another copy of the class is still a PageProblem (pages bundled apart)", async () => {
  const copy = await import("./page-problem.mjs?another-bundle");
  assert.notEqual(copy.PageProblem, PageProblem);
  assert.ok(new copy.PageProblem("missing") instanceof PageProblem);
  assert.ok(!(new Error("missing") instanceof PageProblem));
});

test("a game that stopped leads back to Play and to the replays, with the error's first line", () => {
  const card = problemFor(new PageProblem("gameStopped", { cause: "engine exited\n  at x" }), {
    home: HOME,
    reload,
    play: "/play",
  });
  assert.equal(card.text, "The engine stopped during the game. engine exited.");
  assert.deepEqual(
    card.actions.map((a) => a.label),
    [ACTIONS.play, ACTIONS.home],
  );
});
