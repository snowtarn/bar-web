import assert from "node:assert/strict";
import { test } from "node:test";
import { momentOf, restoreShown } from "./moment.mjs";

function toggle(open) {
  return {
    open,
    set(on) {
      this.open = on;
    },
  };
}

// An interface as mountInterface makes it, as far as a moment goes.
function interfaceWith({ open = false, player = null, selection = [] } = {}) {
  const ctx = {
    transport: { frame: () => 900, paused: () => true, speed: () => 2 },
    cameraFog: { state: { fog: 1, follow: null } },
    panels: { minimap: toggle(open), players: toggle(!open) },
    chat: toggle(open),
    settings: { spoilers: open, rotate: open },
    players: { expanded: player },
    viewer: { selection },
    hud: { select: (ids) => (ctx.viewer.selection = ids) },
    bar: { setSpoilers: () => {} },
    refillMenu: () => {},
  };
  return ctx;
}

test("a moment holds the place, the playback and the view", () => {
  const camera = { x: 1, z: 2, distance: 50 };
  const { shown, ...place } = momentOf(interfaceWith(), camera);
  const view = { fog: 1, follow: null };
  assert.deepEqual(place, { frame: 900, camera, view, paused: true, speed: 2 });
});

test("the speed asked for wins over the one played at", () => {
  assert.equal(momentOf({ ...interfaceWith(), wantedSpeed: 4 }, null).speed, 4);
});

test("a new page shows what the old one showed", () => {
  const before = momentOf(interfaceWith({ open: true, player: 3, selection: [7, 9] }), null);
  const page = interfaceWith();
  restoreShown(page, JSON.parse(JSON.stringify(before.shown)));
  assert.deepEqual(momentOf(page, null), before);
});
