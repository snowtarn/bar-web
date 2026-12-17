import assert from "node:assert/strict";
import { test } from "node:test";
import { chatLineOf, liveChatLine, sayLine, spectatorNames, spectatorsOf } from "./engine-chat.mjs";

const logged = (text) => `\x1b[90m[t=00:01:02.345678][f=0000123] \x1b[39m${text}`;

test("a player's message to all, as the engine logs it", () => {
  assert.deepEqual(chatLineOf(logged("<Amy> gl hf")), {
    from: "Amy",
    role: "player",
    audience: "all",
    text: "gl hf",
  });
});

test("to allies, from a spectator to spectators, from the server", () => {
  assert.equal(chatLineOf(logged("<Amy> Allies: mex left")).audience, "allies");
  assert.deepEqual(chatLineOf(logged("[Bo] Spectators: nice"), new Set(["Bo"])), {
    from: "Bo",
    role: "spectator",
    audience: "spectators",
    text: "nice",
  });
  assert.deepEqual(chatLineOf("> Player Amy left"), {
    from: null,
    role: "server",
    audience: "all",
    text: "Player Amy left",
  });
});

test("the engine's other lines are no chat", () => {
  assert.equal(chatLineOf(logged("[RenderInterface] commands: 1 applied")), null);
  assert.equal(chatLineOf(logged("Loading map")), null);
  assert.equal(chatLineOf(logged("<Amy> ")), null);
});

test("the page says a line through Recoil's say, to all, allies or spectators", () => {
  assert.equal(sayLine("hi"), "say hi");
  assert.equal(sayLine(" go \n now ", "allies"), "say a:go now");
  assert.equal(sayLine("gg", "spectators"), "say s:gg");
});

test("the spectators are the start script's players with spectator=1", () => {
  const script = "[GAME]{[PLAYER0]{name=Amy;team=0;spectator=0;}[PLAYER1]{name=Bo;spectator=1;}}";
  assert.deepEqual([...spectatorsOf(script)], ["Bo"]);
  assert.deepEqual([...spectatorsOf()], []);
});

test("a live game's chat line is the interface's: the frame its log line names, sender, audience", () => {
  assert.deepEqual(liveChatLine(logged("<Amy> Allies: push mid"), new Set(), 500), {
    frame: 123,
    from: "Amy",
    to: "allies",
    text: "push mid",
  });
  const beforeTheGame = "[t=00:00:01.000000][f=-000001] <Amy> hi";
  assert.equal(liveChatLine(beforeTheGame, new Set(), 7).frame, 7); // the frame now
  assert.equal(liveChatLine(logged("> the server speaks")), null); // no sender: no chat line
});

test("a client's spectators are the player table's and ourselves: the script names only us", () => {
  const client = "[GAME]{HostIP=1.2.3.4;MyPlayerName=Me;IsHost=0;}";
  const players = [
    { name: "Amy", spectator: false },
    { name: "Late", spectator: true },
  ];
  assert.deepEqual([...spectatorNames(client, players, "Me")].sort(), ["Late", "Me"]);
  assert.deepEqual([...spectatorNames(client, null, null)], []);
});

test("our own line to spectators is chat once we are known as a spectator", () => {
  const line = logged("[Me] Spectators: hello");
  assert.equal(chatLineOf(line, spectatorsOf("[GAME]{MyPlayerName=Me;}")), null);
  assert.deepEqual(chatLineOf(line, spectatorNames("", [], "Me")), {
    from: "Me",
    role: "spectator",
    audience: "spectators",
    text: "hello",
  });
});
