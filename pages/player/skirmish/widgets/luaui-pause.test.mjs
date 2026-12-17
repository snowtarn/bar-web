import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PAUSE_URL } from "./luaui-pause.mjs";

const PAUSE_WIDGET = readFileSync(new URL(PAUSE_URL), "utf8");

test("the widget keeps who paused, the server's frame and the game's end in WG", () => {
  assert.match(
    PAUSE_WIDGET,
    /WG\.barwebPause = \{ paused = paused and true or false, by = name or "" \}/,
  );
  assert.match(PAUSE_WIDGET, /WG\.barwebServerFrame = serverFrame/);
  assert.match(PAUSE_WIDGET, /WG\.barwebGameOver = true/);
});
