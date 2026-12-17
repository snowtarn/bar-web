import assert from "node:assert/strict";
import { test } from "node:test";
import { echoed } from "./live-echo.mjs";

test("the net player's lines, sync problems and the server's messages are echoed", () => {
  assert.ok(echoed("[f=0] [net-player] ready (GameSetup)"));
  assert.ok(echoed("[DESYNC WARNING] checksum 1 from player 0"));
  assert.ok(echoed("Error: [PreGame::UpdateClientNet] server connection timeout"));
});

test("other engine lines are not", () => {
  assert.ok(!echoed("[Sound] OpenAL info:"));
});
