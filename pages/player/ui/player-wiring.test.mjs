import assert from "node:assert/strict";
import { test } from "node:test";
import { choosePlayer, leavePlayersToBar } from "./player-wiring.mjs";
import { UndoStack } from "./toggle.mjs";

function page() {
  const shown = {};
  const show = (name) => ({ show: (on) => Object.assign(shown, { [name]: on }) });
  const ctx = {
    world: () => ({ teams: [], players: [], states: null }),
    players: { expanded: null, shown: true },
    resources: { on: true },
    undo: new UndoStack(),
    panels: { players: { set: (open) => Object.assign(shown, { open }) } },
    playerList: show("list"),
    resourceBars: show("bars"),
    parts: { tell() {} },
    refillMenu() {},
  };
  return { ctx, shown };
}

test("with BAR's players list ours goes, handle and all, and the resource bars", () => {
  const { ctx, shown } = page();
  leavePlayersToBar(ctx);
  assert.deepEqual(shown, { open: false, list: false, bars: false });
});

test("Escape closes the details opened last", () => {
  const { ctx } = page();
  choosePlayer(ctx, 3);
  choosePlayer(ctx, 5);
  assert.equal(ctx.players.expanded, 5);
  ctx.undo.undoLatest();
  assert.equal(ctx.players.expanded, null);
  assert.equal(ctx.undo.undoLatest(), false);
});
