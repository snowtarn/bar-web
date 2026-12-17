import assert from "node:assert/strict";
import { test } from "node:test";
import { repeats } from "./painter.mjs";

test("game textures repeat as the engine loads them, unless their name asks for clamping", () => {
  assert.ok(repeats("LuaUI/Images/paralyzed.png"));
  assert.ok(repeats(":l:LuaUI/Images/barglow-center.png"));
  assert.ok(!repeats(":lc:LuaUI/Images/x.png"));
  assert.ok(!repeats(":c:x.png"));
});
