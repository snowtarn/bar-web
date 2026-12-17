import assert from "node:assert/strict";
import { test } from "node:test";
import { configWatcher } from "./config-watch.mjs";

// A watcher over files held in `files` (path -> text), and the changes it posted.
function watching({ running = true } = {}) {
  const files = { "/w/springsettings.cfg": "A = 1\n" };
  const posted = [];
  const state = { running };
  const tick = configWatcher({
    read: (path) => files[path] ?? "",
    directory: "/w",
    running: () => state.running,
    post: (change) => posted.push(change),
  });
  return { files, posted, state, tick };
}

test("the first tick of a running game is the baseline: nothing is posted", () => {
  const { posted, tick } = watching();
  tick();
  tick();
  assert.deepEqual(posted, []);
});

test("nothing is read before the game runs", () => {
  const { files, posted, state, tick } = watching({ running: false });
  tick();
  files["/w/springsettings.cfg"] = "A = 2\n";
  state.running = true;
  tick();
  files["/w/springsettings.cfg"] = "A = 3\n";
  tick();
  assert.deepEqual(posted, [{ config: { A: "3" } }]);
});

test("a changed config key is posted once", () => {
  const { files, posted, tick } = watching();
  tick();
  files["/w/springsettings.cfg"] = "A = 1\nB = 2\n";
  tick();
  tick();
  assert.deepEqual(posted, [{ config: { B: "2" } }]);
});

test("the widget data is posted when its file changes, and not while it is missing", () => {
  const { files, posted, tick } = watching();
  tick();
  files["/w/LuaUI/Config/BYAR.lua"] = "return {}";
  tick();
  assert.deepEqual(posted, [{ config: {}, widgetData: "return {}" }]);
});
