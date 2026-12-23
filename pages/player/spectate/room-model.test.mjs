import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aiLabel,
  flagOf,
  memberActions,
  memberStatus,
  moveChoices,
  shareText,
  shownStatus,
  skillText,
  startAdvice,
  teamsOf,
  viewKey,
  voteSummary,
  voteTitle,
} from "./room-model.mjs";

const player = (name, ally, extra = {}) => ({ name, kind: "player", team: ally, ally, ...extra });
const ROOM = {
  me: "me",
  running: false,
  settings: {},
  rects: [],
  members: [
    { name: "Host[EU1][3]", kind: "host" },
    player("me", 0),
    player("bob", 1, { skill: { value: 18.2, origin: "rating" } }),
    player("amy", 1, { skill: { value: 24.5, origin: "rating" } }),
    { name: "watcher", kind: "spectator" },
  ],
};

test("teams: players grouped by ally team, the best skill first, spectators and host apart", () => {
  const { teams, spectators, host } = teamsOf(ROOM);
  assert.deepEqual(
    teams.map((t) => [t.ally, t.members.map((m) => m.name)]),
    [
      [0, ["me"]],
      [1, ["amy", "bob"]],
    ],
  );
  assert.deepEqual(
    spectators.map((m) => m.name),
    ["watcher"],
  );
  assert.equal(host?.name, "Host[EU1][3]");
});

test("teams: empty teams show for the autohost's team count and the map's start boxes", () => {
  const empty = { ...ROOM, members: [ROOM.members[0]], settings: { nbTeams: "4" } };
  assert.equal(teamsOf(empty).teams.length, 4);
  const boxed = { ...empty, settings: {}, rects: [1, 2, 3].map((ally) => ({ ally })) };
  assert.equal(teamsOf(boxed).teams.length, 3);
  assert.equal(teamsOf({ ...empty, settings: {} }).teams.length, 2);
});

test("flags from country codes; unknown ones have none", () => {
  assert.equal(flagOf("SE"), "\u{1F1F8}\u{1F1EA}");
  assert.equal(flagOf("??"), "");
  assert.equal(flagOf(undefined), "");
});

test("a skill: one decimal, marked when it is only a rank or out of date", () => {
  assert.equal(skillText({ value: 24.53, origin: "rating" }), "24.5");
  assert.equal(skillText({ value: 6, origin: "rank" }), "~6");
  assert.equal(skillText(undefined), "");
});

test("a vote's command in words", () => {
  assert.equal(voteTitle("forcestart"), "Force the game to start");
  assert.equal(voteTitle("set map DSDR 4.0"), "Change the map to DSDR 4.0");
  assert.equal(voteTitle("resign Bob TEAM"), "Resign Bob's team");
  assert.equal(voteTitle("kick Bob"), "Kick Bob");
  assert.equal(voteTitle("somethingnew a b"), "Somethingnew a b");
});

test("a vote counts down from when its line was read", () => {
  const vote = {
    caller: "lebel",
    command: "forcestart",
    yes: 2,
    no: 0,
    yesNeeded: 4,
    secondsLeft: 40,
    readAt: 1000,
  };
  const summary = voteSummary(vote, 11_000);
  assert.deepEqual(
    [summary.title, summary.yes, summary.yesNeeded, summary.seconds],
    ["Force the game to start", 2, 4, 30],
  );
  assert.equal(voteSummary({ ...vote, secondsLeft: undefined }, 5000).seconds, null);
  assert.equal(voteSummary(vote, 99_000).seconds, 0);
});

test("Start: allowed for a player with nothing in the way", () => {
  assert.deepEqual(startAdvice(ROOM, null).enabled, true);
});

test("Start says why it is blocked", () => {
  const why = (room, progress = null) => startAdvice(room, progress).reason;
  assert.match(why(ROOM, "game: 3 of 90 files"), /Waiting for the files: game: 3 of 90/);
  assert.match(why({ ...ROOM, vote: { command: "x" } }), /A vote is running/);
  const watching = {
    ...ROOM,
    members: ROOM.members.map((m) => (m.name === "me" ? { name: "me", kind: "spectator" } : m)),
  };
  assert.match(why(watching), /Press Play/);
  assert.match(why({ ...ROOM, rects: [{ ally: 0 }] }), /start boxes for 1 teams, but 2 teams/);
  assert.match(why({ ...ROOM, members: [ROOM.members[0]] }), /Press Play|No player/);
});

test("Start in a running game becomes Join game", () => {
  const advice = startAdvice({ ...ROOM, running: true }, null);
  assert.deepEqual([advice.label, advice.enabled], ["Join game", false]);
});

test("a room by link's running game is not joined: its Start just waits", () => {
  const advice = startAdvice({ ...ROOM, running: true, link: "https://site.example/room/x" }, null);
  assert.deepEqual(
    [advice.label, advice.enabled, advice.reason],
    ["Start", false, "The game is running. You can join the next one from this room."],
  );
});

// Our own room: me alone, then with an AI.
const OURS = {
  ...ROOM,
  title: "Private battle 3",
  owner: true,
  password: "pw",
  members: [{ name: "Host[EU1][3]", kind: "host" }, player("me", 0)],
};
const withAi = {
  ...OURS,
  members: [...OURS.members, { name: "SimpleAI1", kind: "ai", team: 1, ally: 1 }],
};

test("our room shows one spare team to put AIs in", () => {
  assert.equal(teamsOf(OURS).teams.length, 2);
  assert.equal(teamsOf(withAi).teams.length, 3);
  assert.equal(teamsOf({ ...withAi, owner: false }).teams.length, 2);
});

test("our room starts with two teams, without a vote of its own", () => {
  assert.equal(startAdvice(OURS, null).enabled, false);
  assert.match(startAdvice(OURS, null).reason, /two teams/);
  assert.equal(startAdvice(withAi, null).enabled, true);
  assert.match(startAdvice(withAi, null).reason, /Loads the game here/);
  const byLink = { ...withAi, link: "https://site.example/room/x" };
  assert.match(startAdvice(byLink, null).reason, /in your browser/); // no BAR server
});

test("a room by link starts with uneven teams, not with more teams than its map has boxes for", () => {
  const link = "https://site.example/room/x";
  const twoOnOneSide = {
    ...withAi,
    link,
    map: "Hooked 1.1.1",
    members: [...withAi.members, { name: "amy", kind: "player", ally: 1 }],
  };
  assert.equal(startAdvice(twoOnOneSide, null).enabled, true);
  const threeTeams = {
    ...twoOnOneSide,
    members: [...twoOnOneSide.members, { name: "bob", kind: "player", ally: 2 }],
  };
  const advice = startAdvice(threeTeams, null);
  assert.equal(advice.enabled, false);
  assert.equal(advice.reason, "Hooked takes 2 teams of 1.");
});

test("in our room on BAR's server a spectating owner cannot start: its autohost refuses them", () => {
  const spectating = {
    ...withAi,
    members: [
      OURS.members[0],
      { name: "me", kind: "spectator" },
      withAi.members[2],
      { name: "SimpleAI2", kind: "ai", team: 0, ally: 0 },
    ],
  };
  assert.equal(startAdvice(spectating, null).enabled, false);
  assert.match(startAdvice(spectating, null).reason, /Press Play/);
});

test("friends are told our room's title and password; nothing for someone else's room", () => {
  assert.equal(
    shareText(OURS),
    'Friends join room "Private battle 3" with password pw, in BAR or in the Lobby here.',
  );
  assert.equal(shareText(ROOM), null);
  const open = { ...OURS, password: undefined }; // our public room
  assert.equal(
    shareText(open),
    'Anyone may join room "Private battle 3" in BAR or in the Lobby here.',
  );
});

test("a member moves to any other team shown; AIs are named as BAR's lobby names them", () => {
  assert.deepEqual(moveChoices(withAi, withAi.members[2]), [0, 2]);
  assert.equal(aiLabel("BARb"), "BARbarian AI");
  assert.equal(aiLabel("SimpleAI"), "SimpleAI");
});

test("the view is drawn again once the room is ours, and when its map changes", () => {
  const before = viewKey({ ...OURS, owner: false }, null);
  assert.notEqual(viewKey(OURS, null), before);
  assert.notEqual(viewKey({ ...OURS, owner: false, map: "Other" }, null), before);
  assert.equal(viewKey({ ...OURS, owner: false }, null), before);
  assert.notEqual(viewKey({ ...OURS, owner: false }, "3 of 9 MB"), before);
});

test("a new ping alone does not redraw the room", () => {
  const withPing = (ping) => ({ ...OURS, members: OURS.members.map((m) => ({ ...m, ping })) });
  assert.equal(viewKey(withPing(40), null), viewKey(withPing(90), null));
});

test("a room by link shares its link with everyone; only its host starts it", () => {
  const link = "https://site.example/online?room=abc";
  assert.equal(shareText({ ...ROOM, link }), `Friends join with this link: ${link}`);
  const friend = { ...ROOM, link, owner: false };
  assert.equal(startAdvice(friend, null).enabled, false);
});

test("a friend in a room by link is told what Ready is for", () => {
  const advice = (me) =>
    startAdvice({ link: true, owner: false, me: "amy", members: [{ name: "amy", ...me }] }, null)
      .reason;
  const amy = { kind: "player", ready: false };
  assert.equal(advice(amy), "Press Ready to tell the host you can play. The host starts the game.");
  assert.equal(advice({ ...amy, ready: true }), "You are ready. The host starts the game.");
  assert.equal(
    advice({ kind: "spectator" }),
    "The host starts the game. Pick a team to play in it.",
  );
});

const labels = (actions) => actions.map((a) => a.label);
const withAmy = { ...withAi, members: [...withAi.members, player("amy", 1)] };

test("the owner moves an AI or removes it, and moves a player", () => {
  const [ai, amy] = withAmy.members.slice(2);
  assert.deepEqual(labels(memberActions(withAmy, ai)), [
    "Move to Team 1",
    "Move to Team 3",
    "Remove",
  ]);
  assert.deepEqual(memberActions(withAmy, ai)[2].request, { kind: "remove-ai", name: "SimpleAI1" });
  assert.deepEqual(memberActions(withAmy, amy)[0].request, {
    kind: "move-player",
    name: "amy",
    ally: 0,
  });
});

test("the owner also makes a player a watcher, in a room by link and on BAR's server", () => {
  const amy = withAmy.members[3];
  const watcher = { label: "Make a watcher", request: { kind: "spectate", name: "amy" } };
  assert.deepEqual(memberActions(withAmy, amy).at(-1), watcher);
  assert.deepEqual(memberActions({ ...withAmy, link: "https://x/room/a" }, amy).at(-1), watcher);
});

test("a room by link's owner puts a watcher on a team; on BAR's server they cannot", () => {
  const watcher = { name: "w", kind: "spectator" };
  const byLink = { ...withAmy, link: "https://x/room/a" };
  assert.deepEqual(memberActions(byLink, watcher)[0].request, {
    kind: "move-player",
    name: "w",
    ally: 0,
  });
  assert.deepEqual(memberActions(withAmy, watcher), []);
});

test("no actions on our own row, someone else's room or a running game", () => {
  const [me, ai] = withAmy.members.slice(1);
  assert.deepEqual(memberActions(withAmy, me), []);
  assert.deepEqual(memberActions({ ...withAmy, owner: false }, ai), []);
  assert.deepEqual(memberActions({ ...withAmy, running: true }, ai), []);
});

test("a member's state: a ring while its files download, a dot once ready, else words", () => {
  assert.deepEqual(memberStatus(player("a", 0, { files: 42.7 })), { ring: 42 });
  assert.deepEqual(memberStatus(player("a", 0, { files: 100, ready: true })), { dot: true });
  assert.deepEqual(memberStatus(player("a", 0)), { text: "not ready" });
  assert.deepEqual(memberStatus({ name: "w", kind: "spectator", files: 10 }), { ring: 10 });
  assert.deepEqual(memberStatus({ name: "w", kind: "spectator" }), { text: "" });
  assert.deepEqual(memberStatus({ name: "x", kind: "ai" }), { text: "AI" });
  assert.deepEqual(memberStatus({ name: "x", kind: "ai", opponent: "barb-hard" }), { text: "" });
  assert.deepEqual(shownStatus({ solo: true }, player("a", 0)), { text: "" });
  assert.deepEqual(memberStatus(player("a", 0, { inGame: true, files: 5 })), { text: "in game" });
});

test("a room by link's host is never shown not ready, only its download", () => {
  const link = { link: "https://site.example/room/x" };
  assert.deepEqual(shownStatus(link, player("h", 0, { boss: true })), { text: "" });
  assert.deepEqual(shownStatus(link, player("h", 0, { boss: true, files: 40 })), { ring: 40 });
  assert.deepEqual(shownStatus(link, player("a", 1)), { text: "not ready" });
});

test("in a running game's room a spectator is offered Watch the game", () => {
  const room = { ...ROOM, running: true, watchable: true };
  assert.deepEqual(startAdvice(room, null), {
    label: "Watch the game",
    enabled: true,
    reason: "The game is running.",
    watch: true,
  });
});

test("a player who left the running game is offered the way back into it", () => {
  const room = { ...ROOM, running: true, rejoinable: true };
  assert.deepEqual(startAdvice(room, null), {
    label: "Back into the game",
    enabled: true,
    reason: "The game is running.",
    watch: true,
  });
  assert.notEqual(viewKey(room, null), viewKey({ ...room, rejoinable: undefined }, null));
});

test("a room by link says why its game cannot be watched, or that its match is over", () => {
  const room = { ...ROOM, link: "https://site.example/room/x" };
  const blocked = (extra) => {
    const { enabled, reason } = startAdvice({ ...room, ...extra }, null);
    assert.equal(enabled, false);
    return reason;
  };
  assert.match(blocked({ running: true, watchFull: true }), /no more people can watch/);
  assert.equal(blocked({ over: true }), "This match is over.");
});

test("a room by link's AI is given each difficulty and faction the room offers, its own ticked", () => {
  const room = {
    ...withAmy,
    link: "https://x/room/a",
    ais: ["simpleai", "barb-hard"],
    factions: ["Armada", "Cortex"],
  };
  const ai = { name: "BARb1", kind: "ai", ally: 1, opponent: "barb-hard", faction: "Cortex" };
  const set = memberActions(room, ai).filter((a) => a.request.kind === "set-ai");
  assert.deepEqual(
    set.map((a) => [a.group, a.label, a.checked]),
    [
      ["Difficulty", "Beginner", false],
      ["Difficulty", "Hard", true],
      ["Faction", "Armada", false],
      ["Faction", "Cortex", true],
    ],
  );
  assert.deepEqual(set[2].request, { kind: "set-ai", name: "BARb1", faction: "Armada" });
});

test("Play's room of one: Start plays here, waits for a second team or a map that takes them", () => {
  const solo = { ...withAi, solo: true };
  assert.deepEqual(
    [startAdvice(solo, null).enabled, startAdvice(solo, null).reason],
    [true, "Starts the game here, in your browser."],
  );
  const alone = { ...solo, members: withAi.members.filter((m) => m.kind !== "ai") };
  assert.equal(startAdvice(alone, null).reason, "A game needs two teams. Add an AI.");
});

test("a room by link's host may start while friends are not ready, and is told who", () => {
  const friend = (name, more) => ({ name, kind: "player", ready: true, ally: 1, ...more });
  const room = (...friends) => ({
    ...withAi,
    link: true,
    owner: true,
    me: "host",
    members: [{ name: "host", kind: "player", boss: true, ready: false, ally: 0 }, ...friends],
  });
  const ready = startAdvice(room(friend("amy")), null);
  assert.deepEqual(
    [ready.enabled, ready.reason],
    [true, "Starts the game here, in your browser. Your friends' games join it."],
  );
  const waiting = (...friends) => startAdvice(room(...friends), null).reason;
  const amy = friend("amy", { ready: false });
  const bo = friend("bo", { ready: false, files: 40 });
  const anyway = "You can start anyway.";
  const waits = "The game waits for the download.";
  assert.equal(waiting(amy), `amy has not pressed Ready. ${anyway}`);
  assert.equal(waiting(bo), `bo is still downloading. ${anyway} ${waits}`);
  assert.equal(
    waiting(amy, bo, friend("cy", { ready: false })),
    `bo is still downloading. amy and cy have not pressed Ready. ${anyway} ${waits}`,
  );
  assert.equal(startAdvice(room(amy, bo), null).enabled, true);
});
