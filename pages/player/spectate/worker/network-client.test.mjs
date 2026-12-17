import assert from "node:assert/strict";
import { test } from "node:test";
import { networkClientSettings, spectatedGame, websocketConfig } from "./network-client.mjs";

test("SOCKFS gets the socket's address and the binary subprotocol", () => {
  assert.deepEqual(websocketConfig("ws://h:1/game/g"), {
    websocket: { url: "ws://h:1/game/g", subprotocol: "binary" },
  });
});

test("a spectated battle's game version and map name its content", () => {
  const battle = { game: "Beyond All Reason test-32189-2da8472", map: "Supreme Isthmus v2.1" };
  assert.deepEqual(spectatedGame(battle), {
    game: "Beyond All Reason test-32189-2da8472",
    map: { name: "Supreme Isthmus v2.1", fileName: "supreme_isthmus_v2.1" },
  });
  assert.throws(() => spectatedGame({ game: "", map: "x" }), /names no game version/);
  assert.throws(() => spectatedGame(undefined), /names no game version/);
});

test("a network client never ends the game for a quiet server, nor reconnects", () => {
  assert.deepEqual(networkClientSettings(), { NetworkTimeout: "0", ReconnectTimeout: "0" });
});
