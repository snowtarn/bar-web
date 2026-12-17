import assert from "node:assert/strict";
import { test } from "node:test";
import { leavePlayersToBar } from "./player-wiring.mjs";

test("with BAR's players list the overview goes, handle and all", () => {
  const set = [];
  const ctx = {
    panels: { players: { set: (on) => set.push(on) } },
    playerView: { view: { hidden: false } },
  };
  leavePlayersToBar(ctx);
  assert.deepEqual(set, [false]);
  assert.equal(ctx.playerView.view.hidden, true);
});
