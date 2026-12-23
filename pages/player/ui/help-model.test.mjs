import assert from "node:assert/strict";
import { test } from "node:test";
import { helpLines, helpMode, helpSeen, rememberHelpSeen } from "./help-model.mjs";

const what = (lines) => lines.map(([w]) => w);

test("a touch screen is told about fingers, a mouse about buttons; both about the bar and views", () => {
  const touch = helpLines({ touch: true });
  const mouse = helpLines({ touch: false });
  assert.match(touch.find(([w]) => w === "Zoom and turn")[1], /pinch/);
  assert.match(mouse.find(([w]) => w === "Zoom")[1], /wheel/);
  for (const lines of [touch, mouse])
    for (const view of ["Time", "Chat", "Minimap", "Options"])
      assert.ok(what(lines).includes(view));
});

test("a recorded replay's help names the step keys and the next fight, but not on a touch screen", () => {
  assert.ok(what(helpLines({ touch: false, steps: true })).includes("Step"));
  assert.ok(!what(helpLines({ touch: false })).includes("Step"));
  assert.ok(!what(helpLines({ touch: true, steps: true })).includes("Step"));
  assert.ok(what(helpLines({ touch: false, steps: true })).includes("Next fight"));
});

test("the help is shown once: closed, this browser remembers it", () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(helpSeen(storage), false);
  rememberHelpSeen(storage);
  assert.equal(helpSeen(storage), true);
});

test("a browser that refuses storage is not shown the help unasked", () => {
  const refusing = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
  };
  assert.equal(helpSeen(refusing), true);
  assert.equal(helpSeen(null), true);
  assert.doesNotThrow(() => rememberHelpSeen(refusing));
});

test("the help shows by itself to people, not to test tools or measured runs, unless help= says", () => {
  const mode = (query, automated = false) => helpMode(new URLSearchParams(query), { automated });
  assert.equal(mode(""), "first");
  assert.equal(mode("", true), "menu");
  assert.equal(mode("help=1", true), "asked");
  assert.equal(mode("help=0"), "menu");
  for (const query of ["sync=1", "check=30", "measure=1", "stop=measured"])
    assert.equal(mode(query), "menu", query);
});
