import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_ALLY_TEAM } from "../reader/layout.ts";
import { SightWatch, type WatchedView } from "./sight-watch.ts";

/** A view whose grid has come. */
const view = (allyTeam: number, gridCopies = 1): WatchedView => ({
  allyTeam,
  gridActive: allyTeam !== NO_ALLY_TEAM,
  gridCopies,
});

test("a view shown, another and none again are each told once", () => {
  const watch = new SightWatch();
  assert.equal(watch.changed(view(NO_ALLY_TEAM)), false);
  for (const team of [0, 1, NO_ALLY_TEAM]) {
    assert.equal(watch.changed(view(team)), true, `team ${team}`);
    assert.equal(watch.changed(view(team, 2)), false, `team ${team} again`);
  }
});

test("a view counts once its grid has come", () => {
  const watch = new SightWatch();
  assert.equal(watch.changed({ ...view(0), gridActive: false }), false);
  assert.equal(watch.changed(view(0)), true);
});

test("after a jump in time the next grid is told, once", () => {
  const watch = new SightWatch();
  watch.changed(view(0));
  watch.restart(view(0));
  assert.equal(watch.changed(view(0)), false);
  assert.equal(watch.changed(view(0, 2)), true);
  assert.equal(watch.changed(view(0, 3)), false);
});
