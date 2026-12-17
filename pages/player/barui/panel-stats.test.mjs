import assert from "node:assert/strict";
import { test } from "node:test";
import { guardProblems, parseStats, statsLines } from "./panel-stats.mjs";

const TEXT =
  "T gui_gridmenu.lua 4 1 0.5 1200 1 200000 1\nW gui_gridmenu.lua Clear(part of a texture) 2";

test("a panel's statistics and the refused calls are read", () => {
  const { panels, refused } = parseStats(TEXT);
  assert.deepEqual(panels, [
    {
      panel: "gui_gridmenu.lua",
      draws: 4,
      msTotal: 1,
      msMax: 0.5,
      bytesMax: 1200,
      budgetMs: 1,
      budgetBytes: 200000,
      over: 1,
      msMean: 0.25,
    },
  ]);
  assert.deepEqual(refused, [
    { panel: "gui_gridmenu.lua", call: "Clear(part of a texture)", count: 2 },
  ]);
});

test("the profile's engine values and call-in totals are read", () => {
  const { profile } = parseStats("E frame 300\nE Sim 12.5\nC gui_a.lua:GameFrame 5 7.25 12");
  assert.deepEqual(profile, {
    engine: { frame: 300, Sim: 12.5 },
    calls: { "gui_a.lua:GameFrame": { calls: 5, ms: 7.25, kb: 12 } },
  });
});

test("empty statistics have no panels and no problems", () => {
  const stats = parseStats("");
  assert.deepEqual(stats, {
    panels: [],
    refused: [],
    typing: false,
    viewedTeam: null,
    pause: null,
    serverFrame: null,
    gameOver: false,
    music: null,
    profile: { engine: {}, calls: {} },
  });
  assert.deepEqual(guardProblems(stats), []);
});

test("V 3: the team the engine views as", () => {
  assert.equal(parseStats("P 3 1\nV 3").viewedTeam, 3);
});

test("G: the game server's frame", () => {
  assert.equal(parseStats("Z 0 \nG 54321\n").serverFrame, 54321);
});

test("O: the game is over", () => {
  assert.equal(parseStats("G 54321\nO\n").gameOver, true);
  assert.equal(parseStats("G 54321\n").gameOver, false);
});

test("Z: the last pause or unpause and who made it", () => {
  assert.deepEqual(parseStats("V 3\nZ 1 Dilo\n").pause, { paused: true, by: "Dilo" });
  assert.deepEqual(parseStats("Z 0 \n").pause, { paused: false, by: "" });
});

test("K 1: BAR's chat input is open", () => {
  assert.equal(parseStats("P 3 1\nK 1\nT gui_chat.lua 1 0 0 0 3 60000 0").typing, true);
  assert.equal(parseStats("T gui_chat.lua 1 0 0 0 3 60000 0").typing, false);
});

test("M: the music stream BAR's widget asked for, its file name with spaces", () => {
  const { music } = parseStats("K 0\nM 4 0.250 1 music/original/peace/Ryan Krause - Sanctum.ogg\n");
  assert.deepEqual(music, {
    serial: 4,
    volume: 0.25,
    paused: true,
    file: "music/original/peace/Ryan Krause - Sanctum.ogg",
  });
  assert.equal(parseStats("M 5 1.000 0 ").music.file, "");
});

test("refused calls and draws over the size budget are the guard's problems", () => {
  assert.deepEqual(guardProblems(parseStats(TEXT)), [
    "gui_gridmenu.lua: Clear(part of a texture) refused 2×",
    "gui_gridmenu.lua: 1 of 4 draws over its size",
  ]);
});

test("a mean draw time over the budget is a problem; a long single draw is not", () => {
  const slow = parseStats("T gui_a.lua 2 3 2.5 10 1 100 0");
  assert.deepEqual(guardProblems(slow), ["gui_a.lua: mean draw 1.50 ms, over its 1 ms"]);
  assert.deepEqual(guardProblems(parseStats("T gui_a.lua 10 3 2.5 10 1 100 0")), []);
});

test("the diagnostics give each panel's mean and longest time and its size", () => {
  const [line] = statsLines(parseStats(TEXT));
  assert.equal(
    line,
    "gui_gridmenu.lua 4 draws · 0.25 ms (max 0.50, budget 1) · 1 kB (budget 200) · over 1",
  );
});
