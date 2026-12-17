import assert from "node:assert/strict";
import { test } from "node:test";
import {
  atEnd,
  audienceLabel,
  chatLabel,
  chatList,
  chatMarks,
  chatSeekFrame,
  chatSenders,
  isChatEnter,
  nowIndex,
  senderTeam,
  typedText,
  visibleChat,
} from "./chat-model.mjs";

const line = (frame, text = "gl hf") => ({ frame, from: "Alice", to: "all", text });

test("only the lines of the last few seconds show, newest last, at most two", () => {
  const lines = [line(0), line(100), line(200), line(300), line(900)];
  assert.deepEqual(
    visibleChat(lines, 310).map((l) => l.frame),
    [200, 300],
  );
  assert.deepEqual(visibleChat(lines, 50), [lines[0]]);
});

test("a line says who it was said to: all, spectators, or the sender's team by its number", () => {
  const to = (audience) => ({ ...line(0), to: audience });
  assert.equal(audienceLabel(to("all")), "-> all");
  assert.equal(audienceLabel(to("spectators")), "-> spectators");
  assert.equal(audienceLabel(to("allies"), 0), "-> team 1");
  assert.equal(audienceLabel(to("allies"), 1), "-> team 2");
  assert.equal(audienceLabel(to("allies"), null), "-> allies");
  assert.equal(audienceLabel(to("player:3")), "-> player:3");
});

test("a sender's team is the team of the player of that name, not of a spectator", () => {
  const world = {
    teams: [
      { id: 0, allyTeam: 0 },
      { id: 1, allyTeam: 1 },
    ],
    players: [
      { name: "Alice", team: 0, spectator: false },
      { name: "Bob", team: 1, spectator: false },
      { name: "Watcher", team: 0, spectator: true },
    ],
  };
  assert.equal(senderTeam(world, "Bob")?.allyTeam, 1);
  assert.equal(senderTeam(world, "Watcher"), undefined);
  assert.equal(senderTeam(world, "server"), undefined);
});

test("a player who resigned (a spectator now) keeps the team they started in", () => {
  const world = {
    teams: [
      { id: 0, allyTeam: 0 },
      { id: 1, allyTeam: 1 },
    ],
    players: [{ name: "Bob", team: 0, spectator: true }],
  };
  const started = [{ team: 1, allyTeam: 1, name: "Bob" }];
  assert.equal(senderTeam(world, "Bob", started)?.allyTeam, 1);
  assert.equal(senderTeam(world, "Bob"), undefined);
});

test("a caption is the sender, who it was said to and the text", () => {
  assert.equal(chatLabel({ ...line(0), to: "allies" }, 1), "Alice -> team 2: gl hf");
  assert.equal(chatLabel(line(0)), "Alice -> all: gl hf");
});

const said = (frame, from, to, text) => ({ frame, from, to, text });
const game = [
  said(0, "Alice", "all", "gl hf"),
  said(300, "Bob", "allies", "rush left"),
  said(900, "Alice", "spectators", "nice"),
];
const indexes = (list) => list.map((l) => l.index);

test("the chat view lists what was said by now, the whole game with spoilers", () => {
  assert.deepEqual(indexes(chatList(game, 400, {})), [0, 1]);
  assert.deepEqual(indexes(chatList(game, 400, { spoilers: true })), [0, 1, 2]);
});

test("the chat view filters by sender, audience and text", () => {
  const all = { spoilers: true };
  assert.deepEqual(indexes(chatList(game, 0, { ...all, from: "Alice" })), [0, 2]);
  assert.deepEqual(indexes(chatList(game, 0, { ...all, to: "allies" })), [1]);
  assert.deepEqual(indexes(chatList(game, 0, { ...all, query: "NICE" })), [2]);
  assert.deepEqual(indexes(chatList(game, 0, { ...all, query: "bob" })), [1]);
});

test("the line of now is the newest one said at or before the frame", () => {
  assert.equal(nowIndex(game, 299), 0);
  assert.equal(nowIndex(game, 300), 1);
  assert.equal(nowIndex(game, -1), -1);
});

test("a tap on a line seeks three seconds before it, never before the game", () => {
  assert.equal(chatSeekFrame(game[1]), 210);
  assert.equal(chatSeekFrame(game[0]), 0);
});

test("lines are labelled with their audience and senders listed once", () => {
  assert.deepEqual(
    game.map((l) => audienceLabel(l, 1)),
    ["-> all", "-> team 2", "-> spectators"],
  );
  assert.deepEqual(chatSenders(game), ["Alice", "Bob"]);
});

test("chat lines are marks on the bar, close ones merged, only those said by now", () => {
  const frames = { first: 0, last: 1000 };
  const marks = chatMarks(game, frames, 1000, { mergeWithin: 0.05 });
  assert.deepEqual(
    marks.map((m) => [m.at, m.count]),
    [
      [0, 1],
      [0.3, 1],
      [0.9, 1],
    ],
  );
  assert.equal(chatMarks(game, frames, 400, { mergeWithin: 0.5 })[0].count, 2);
});

test("a typed line is said on one line; a blank one is not said", () => {
  assert.equal(typedText("  gl\n  hf "), "gl hf");
  assert.equal(typedText(" \n "), null);
});

test("a plain Enter outside the page's fields starts a chat line", () => {
  const key = (extra) => ({ key: "Enter", target: { tagName: "CANVAS" }, ...extra });
  assert.equal(isChatEnter(key()), true);
  assert.equal(isChatEnter(key({ target: { tagName: "INPUT" } })), false);
  assert.equal(isChatEnter(key({ ctrlKey: true })), false);
  assert.equal(isChatEnter(key({ isComposing: true })), false);
  assert.equal(isChatEnter(key({ key: "a" })), false);
});

test("a list is at its end when nothing is left below, a rounded pixel allowed", () => {
  assert.equal(atEnd({ scrollTop: 600, scrollHeight: 800, clientHeight: 200 }), true);
  assert.equal(atEnd({ scrollTop: 599.5, scrollHeight: 800, clientHeight: 200 }), true);
  assert.equal(atEnd({ scrollTop: 500, scrollHeight: 800, clientHeight: 200 }), false);
});
