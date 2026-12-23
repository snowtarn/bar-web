import assert from "node:assert/strict";
import { test } from "node:test";
import { AddressRefused } from "../../shared/own-address.mjs";
import { ACTIONS, HttpError } from "../../ui/problems.mjs";
import {
  anywayAddress,
  drawingFailure,
  PageProblem,
  problemAfter,
  problemFor,
  refusalProblem,
  showFirst,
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

test("a missing replay that can be converted is asked for from its card", () => {
  const convert = () => {};
  for (const kind of ["unconverted", "notConverted"]) {
    const { actions } = problemFor(new PageProblem(kind), { home: HOME, reload, convert });
    assert.deepEqual(actions[0], { label: ACTIONS.convert, run: convert });
    assert.equal(actions[1].label, ACTIONS.home);
  }
});

test("a request not taken says why, and is offered again only where that can help", () => {
  const convert = () => {};
  const after = (answer) => problemFor(problemAfter(answer), { home: HOME, reload, convert });
  const labelsAfter = (answer) => after(answer).actions.map((a) => a.label);
  assert.equal(problemAfter({ state: "waiting" }), null);
  assert.match(after({ error: "too_long", limit: 90 }).text, /at most 90 minutes/);
  assert.deepEqual(labelsAfter({ error: "too_long", limit: 90 }), [ACTIONS.home]);
  assert.deepEqual(labelsAfter({ error: "bar_unanswered" }), [ACTIONS.convert, ACTIONS.home]);
  assert.deepEqual(labelsAfter({ state: "failed", reason: "desync" }), [ACTIONS.home]);
});

test("a replay that cannot be converted says why, and leads back to the list", () => {
  const problem = new PageProblem("unconvertible", { detail: "too_long" });
  assert.match(problemFor(problem, { home: HOME, reload }).text, /too long/);
  assert.deepEqual(labels(problem), [ACTIONS.home]);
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

test("a browser without Atomics is told about the browser, not the graphics card", () => {
  assert.equal(drawingFailure({}), "browserLacks");
  assert.equal(drawingFailure({ Atomics }), "noDrawing");
  const card = problemFor(new PageProblem("browserLacks"), { home: HOME, reload });
  assert.match(card.text, /Lockdown Mode/);
});

test("in a room's frame the one way on is the way back to the room", () => {
  const leave = { label: ACTIONS.room, run: () => {} };
  for (const kind of ["gameStopped", "outOfMemory", "gameLost", "engineOff"]) {
    const card = problemFor(new PageProblem(kind), { home: HOME, reload, play: "/play", leave });
    assert.deepEqual(card.actions, [leave], kind);
  }
});

test("in a room's frame a lost graphics device offers a reload and the way back, its host the way back", () => {
  const leave = { label: ACTIONS.room, run: () => {} };
  const ways = (kind) =>
    problemFor(new PageProblem(kind), { home: HOME, reload, leave }).actions.map((a) => a.label);
  assert.deepEqual(ways("gpuLost"), [ACTIONS.reload, ACTIONS.room]);
  assert.deepEqual(ways("hostGpuLost"), [ACTIONS.room]);
});

test("a page of another release than its frame's reloads the whole site page", () => {
  const reloadSite = () => {};
  const card = problemFor(new PageProblem("otherRelease"), { home: HOME, reload, reloadSite });
  assert.deepEqual(card.actions, [{ label: ACTIONS.reload, run: reloadSite }]);
});

// A stand-in for the page a card is shown on: the few DOM calls ui/problem.mjs makes.
function fakePage() {
  const cards = [];
  const element = () => {
    const e = { dataset: {}, text: "", setAttribute() {} };
    e.append = (...nodes) => {
      for (const n of nodes) e.text += typeof n === "string" ? n : n.text;
    };
    e.remove = () => cards.splice(cards.indexOf(e), 1);
    e.addEventListener = () => {};
    return e;
  };
  const root = {
    append: (card) => cards.push(card),
    querySelectorAll: () => [...cards],
    querySelector: () => cards.find((c) => "pageProblem" in c.dataset) ?? null,
  };
  return { cards, root, document: { createElement: element } };
}

test("the first problem of a load stays: a later one does not replace its card", (t) => {
  const page = fakePage();
  globalThis.document = page.document;
  t.after(() => delete globalThis.document);
  const say = (kind) => problemFor(new PageProblem(kind), { home: HOME, reload });
  showFirst(page.root, say("noDrawing"));
  showFirst(page.root, say("missing"));
  assert.equal(page.cards.length, 1);
  assert.match(page.cards[0].text, /cannot draw/);
});
