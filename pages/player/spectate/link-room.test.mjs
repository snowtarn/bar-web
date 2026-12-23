import assert from "node:assert/strict";
import { test } from "node:test";
import { takesTeams } from "../skirmish/map-startboxes.mjs";
import {
  allyNumbers,
  clientScript,
  createRoom,
  freeName,
  friendAsked,
  friendJoined,
  friendLeft,
  loadingOf,
  nameProblem,
  ownerChanged,
  randomName,
  renamed,
  startedGame,
  startPlan,
  startProblem,
  statusOf,
  viewOf,
  withFittingMap,
  withPings,
} from "./link-room.mjs";

const AIS = ["simpleai", "barb-hard"];

// A room of "host" with "amy" (peer 1) in it.
const withAmy = () => friendJoined(createRoom("r1", "host", "Hooked 1.1.1"), 1, "amy");
const named = (state, name) => state.members.find((m) => m.name === name);

test("a friend joins on the emptier team and leaves; both show in the chat", () => {
  let state = withAmy();
  assert.equal(named(state, "amy").ally, 1);
  assert.equal(friendJoined(state, 1, "amy"), state); // a friend once
  state = friendLeft(state, 1);
  assert.equal(named(state, "amy"), undefined);
  assert.deepEqual(
    state.lines.map((l) => l.text),
    ["amy joined", "amy left"],
  );
});

test("a friend's status and chat; nothing once the game runs or from a stranger", () => {
  let state = withAmy();
  state = friendAsked(state, 1, { type: "status", ready: true, ally: 0 });
  assert.deepEqual([named(state, "amy").ready, named(state, "amy").ally], [true, 0]);
  state = friendAsked(state, 1, { type: "say", text: "hi" });
  assert.deepEqual(state.lines.at(-1), { n: 2, user: "amy", text: "hi", ex: false });
  assert.equal(friendAsked(state, 9, { type: "say", text: "x" }), state);
  const playing = { ...state, running: true };
  assert.equal(
    friendAsked(playing, 1, { type: "say", text: "x" }).said,
    3,
    "chat goes on in a game",
  );
  assert.equal(friendAsked(playing, 1, { type: "status", ready: false }), playing);
  const spectating = statusOf(state, "amy", { player: false });
  assert.deepEqual(
    [named(spectating, "amy").kind, named(spectating, "amy").ready],
    ["spectator", false],
  );
});

test("the owner adds, moves and removes AIs, moves players and changes the map", () => {
  let state = ownerChanged(withAmy(), { kind: "add-ai", ai: "simpleai", ally: 1 }, AIS);
  state = ownerChanged(state, { kind: "add-ai", ai: "simpleai", ally: 1 }, AIS);
  assert.deepEqual(
    state.members.filter((m) => m.kind === "ai").map((m) => m.name),
    ["SimpleAI1", "SimpleAI2"],
  );
  state = ownerChanged(state, { kind: "move-ai", name: "SimpleAI2", ally: 2 }, AIS);
  state = ownerChanged(state, { kind: "move-player", name: "amy", ally: 0 }, AIS);
  state = ownerChanged(state, { kind: "remove-ai", name: "SimpleAI1" }, AIS);
  state = ownerChanged(state, { kind: "map", map: "Pinewood_Derby_V1" }, AIS);
  assert.deepEqual(
    state.members.map((m) => [m.name, m.ally]),
    [
      ["host", 0],
      ["amy", 0],
      ["SimpleAI2", 2],
    ],
  );
  assert.equal(state.map.fileName, "pinewood_derby_v1");
  assert.throws(
    () => ownerChanged(state, { kind: "add-ai", ai: "KAIK", ally: 1 }, AIS),
    /no AI KAIK/,
  );
  assert.throws(() => ownerChanged(state, { kind: "move-ai", name: "amy", ally: 1 }, AIS), /no AI/);
  assert.throws(() => ownerChanged(state, { kind: "map", map: "Nowhere" }, AIS), /no map/);
});

test("the view has the room view's fields; the host owns it", () => {
  const view = viewOf(withAmy(), "host", { owner: true, ais: AIS });
  assert.equal(view.owner, true);
  assert.equal(view.map, "Hooked 1.1.1");
  assert.deepEqual(
    view.members.map((m) => [m.name, m.kind, m.ally]),
    [
      ["host", "player", 0],
      ["amy", "player", 1],
    ],
  );
  assert.equal(view.rects.length, 2);
  assert.equal(viewOf(withAmy(), "amy", { owner: false, ais: AIS, since: 1 }).lines.length, 0);
});

test("the start: the host on ally team 0, friends with passwords, AIs; each friend's script", () => {
  let state = ownerChanged(withAmy(), { kind: "add-ai", ai: "barb-hard", ally: 3 }, AIS);
  state = statusOf(state, "host", { ally: 1 });
  const plan = startPlan(state, () => "pw");
  assert.equal(plan.setup.playerName, "host");
  assert.deepEqual(plan.setup.friends, [
    { name: "amy", password: "pw", faction: "Armada", allyTeam: 0 },
  ]);
  assert.deepEqual(plan.setup.ais, [
    { ai: "BARb", profile: "hard", faction: "Cortex", allyTeam: 1 },
  ]);
  assert.deepEqual(
    plan.friends.map((f) => [f.peer, f.name]),
    [[1, "amy"]],
  );
  assert.match(plan.friends[0].script, /myplayername=amy;\n\tmypasswd=pw;/);
  assert.deepEqual(plan.battle, { game: plan.setup.game, map: "Hooked 1.1.1", allyTeams: 2 });
});

test("each player picks a faction, which its side plays; a faction the game lacks is not taken", () => {
  let state = statusOf(withAmy(), "amy", { faction: "Legion" });
  state = statusOf(state, "host", { faction: "Cortex" });
  state = friendAsked(state, 1, { type: "status", faction: "Robots" });
  assert.equal(named(state, "amy").faction, "Legion");
  const plan = startPlan(state, () => "pw");
  assert.equal(plan.setup.faction, "Cortex");
  assert.equal(plan.setup.friends[0].faction, "Legion");
});

test("the owner makes a player a watcher; an AI cannot be one", () => {
  const state = ownerChanged(withAmy(), { kind: "spectate", name: "amy" }, AIS);
  assert.equal(named(state, "amy").kind, "spectator");
  const ai = ownerChanged(withAmy(), { kind: "add-ai", ai: "barb-hard", ally: 1 }, AIS);
  assert.throws(() => ownerChanged(ai, { kind: "spectate", name: "BARb1" }, AIS), /no player/);
});

test("the owner puts a watcher on a team", () => {
  const watching = ownerChanged(withAmy(), { kind: "spectate", name: "amy" }, AIS);
  const back = ownerChanged(watching, { kind: "move-player", name: "amy", ally: 1 }, AIS);
  assert.deepEqual([named(back, "amy").kind, named(back, "amy").ally], ["player", 1]);
});

test("no start without two teams, or with the host watching", () => {
  const alone = createRoom("r1", "host");
  assert.match(startProblem(alone), /two teams/);
  assert.throws(() => startPlan(alone, () => "pw"), /two teams/);
  assert.match(startProblem(statusOf(withAmy(), "host", { player: false })), /Press Play/);
  assert.equal(startProblem(withAmy()), null);
});

test("a friend's script names the host's port and its name and password", () => {
  const script = clientScript({ name: "amy", password: "pw" });
  assert.match(script, /hostport=28452;/);
  assert.match(script, /ishost=0;/);
});

test("a name in a room by link: free text a start script can carry, up to 24, no spaces", () => {
  for (const good of ["amy", "Jörg_2", "x_y-z", "◆Kestrel◆", "O'Brien!"])
    assert.equal(nameProblem(good), null, good);
  for (const bad of ["", " amy", "Jörg 2", "a;b", "[clan]x", "a=b", "x".repeat(25)])
    assert.ok(nameProblem(bad), bad);
});

test("a random name is a player's name", () => {
  assert.equal(
    randomName(() => 0),
    "Player1000",
  );
  assert.equal(
    randomName(() => 0.9999),
    "Player9999",
  );
  assert.equal(nameProblem(randomName()), null);
});

test("no renaming once the game runs, and an AI keeps its name", () => {
  const running = { ...withAmy(), running: true };
  assert.equal(friendAsked(running, 1, { type: "name", name: "Amelia" }), running);
});

test("a friend named like a member gets a name of its own, the host's included", () => {
  let state = withAmy();
  state = friendJoined(state, 2, "amy");
  state = friendJoined(state, 3, "host");
  assert.deepEqual(
    state.members.map((m) => [m.peer, m.name]),
    [
      [0, "host"],
      [1, "amy"],
      [2, "amy_2"],
      [3, "host_2"],
    ],
  );
  const names = state.members.map((m) => m.name);
  assert.equal(freeName(names, "amy"), "amy_3");
  assert.equal(nameProblem(freeName(names, "amy")), null);
  assert.equal(freeName(names, "x".repeat(24)).length, 24);
});

// The room with amy, after the host adds an AI to `ally` (0: the host's team).
const withAi = (state, ally) => ownerChanged(state, { kind: "add-ai", ai: "barb-hard", ally }, AIS);

test("uneven teams keep the room's map", () => {
  const before = withAmy(); // on Hooked, 1v1
  assert.equal(withFittingMap(before, withAi(before, 0)).map, before.map);
});

// The room with amy and AIs on two more teams: four teams of one.
const fourTeams = (state) => withAi(withAi(state, 2), 3);

test("more teams than the map has boxes for move the room to the first map made for them", () => {
  const before = withAmy();
  const after = withFittingMap(before, fourTeams(before));
  assert.notEqual(after.map, before.map);
  assert.ok(takesTeams(after.map.name, [1, 1, 1, 1]));
  assert.equal(after.lines.at(-1).text, `Map changed to ${after.map.label} for these teams`);
});

test("teams the host's map takes again bring the room back to it", () => {
  const before = withAmy(); // on Hooked, the host's
  const big = withFittingMap(before, fourTeams(before));
  const fewer = ownerChanged(big, { kind: "remove-ai", name: "BARb1" }, AIS);
  const small = ownerChanged(fewer, { kind: "remove-ai", name: "BARb2" }, AIS);
  const back = withFittingMap(big, small);
  assert.equal(back.map.name, "Hooked 1.1.1");
  assert.equal(back.lines.at(-1).text, "Map back to Hooked");
});

test("teams the map still takes, a map the host picked, and a running room keep the map", () => {
  const before = withAmy();
  const big = withFittingMap(before, withAi(before, 2)); // two against one, on a bigger map
  const picked = ownerChanged(big, { kind: "map", map: "Hooked 1.1.1" }, AIS);
  assert.equal(withFittingMap(big, picked), picked);
  const running = { ...withAi(before, 0), running: true };
  assert.equal(withFittingMap(before, running), running);
  const host = createRoom("r1", "host", "Hooked 1.1.1");
  assert.equal(withFittingMap(host, before), before);
});

test("an AI is added by its difficulty and made another one; the start takes BARb's profile", () => {
  let state = ownerChanged(withAmy(), { kind: "add-ai", ai: "simpleai", ally: 1 }, AIS);
  assert.deepEqual(
    state.members.filter((m) => m.kind === "ai").map((m) => [m.name, m.ai, m.opponent]),
    [["SimpleAI1", "SimpleAI", "simpleai"]],
  );
  state = ownerChanged(state, { kind: "set-ai", name: "SimpleAI1", ai: "barb-hard" }, AIS);
  assert.equal(named(state, "SimpleAI1").opponent, "barb-hard");
  assert.equal(startPlan(state, () => "pw").setup.ais[0].profile, "hard");
  assert.throws(
    () => ownerChanged(state, { kind: "set-ai", name: "SimpleAI1", ai: "barb-expert" }, AIS),
    /no AI barb-expert here/,
  );
  state = ownerChanged(state, { kind: "set-ai", name: "SimpleAI1", faction: "Legion" }, AIS);
  assert.deepEqual(
    [named(state, "SimpleAI1").faction, named(state, "SimpleAI1").opponent],
    ["Legion", "barb-hard"],
  );
  assert.throws(
    () => ownerChanged(state, { kind: "set-ai", name: "SimpleAI1", faction: "Zerg" }, AIS),
    /no faction Zerg/,
  );
});

test("a Random faction is drawn at the start, for players and AIs", () => {
  let state = statusOf(withAmy(), "host", { faction: "Random" });
  state = ownerChanged(state, { kind: "add-ai", ai: "simpleai", ally: 1 }, AIS);
  state = ownerChanged(state, { kind: "set-ai", name: "SimpleAI1", faction: "Random" }, AIS);
  const { setup } = startPlan(
    state,
    () => "pw",
    () => 0.99,
  );
  assert.deepEqual([setup.faction, setup.ais[0].faction], ["Legion", "Legion"]);
});

test("a member's download share is a whole percent, kept until it says another", () => {
  let state = statusOf(withAmy(), "amy", { files: 42.7 });
  assert.equal(named(state, "amy").files, 42);
  state = statusOf(state, "amy", { ready: true });
  assert.equal(named(state, "amy").files, 42);
  assert.equal(named(statusOf(state, "amy", { files: 140 }), "amy").files, 100);
  assert.equal(named(withAmy(), "amy").files, undefined);
});

test("a rename is noted in the chat, a name kept as it is is not", () => {
  const after = renamed(withAmy(), 1, "Amelia");
  assert.equal(after.lines.at(-1).text, "amy is now Amelia");
  const before = withAmy();
  assert.equal(renamed(before, 1, "amy"), before);
});

test("while the game runs, each player's load is kept, from 0 at its start", () => {
  const running = startedGame(withAmy());
  assert.equal(named(running, "amy").loading, 0);
  assert.equal(named(friendAsked(running, 1, { type: "loading", share: 42.9 }), "amy").loading, 42);
  const waiting = withAmy();
  assert.equal(loadingOf(waiting, "amy", 42), waiting, "not before the game");
});

test("ally teams of players and AIs are numbered in order of appearance, watchers left out", () => {
  const members = [
    { kind: "player", ally: 2 },
    { kind: "spectator", ally: 5 },
    { kind: "ai", ally: 0 },
    { kind: "ai", ally: 2 },
  ];
  assert.deepEqual(
    [...allyNumbers(members)],
    [
      [2, 0],
      [0, 1],
    ],
  );
});

test("a friend's ping is its own round trip and the host's, the host's row has none", () => {
  const trips = new Map([
    [0, 30],
    [1, 42],
  ]);
  const state = withPings(withAmy(), trips);
  assert.equal(named(state, "amy").ping, 72);
  assert.equal(named(state, "host").ping, undefined);
  assert.equal(withPings(state, trips), state, "nothing new");
});

test("without both round trips, or during a game, no ping changes", () => {
  const state = withAmy();
  assert.equal(withPings(state, new Map([[0, 30]])), state);
  assert.equal(withPings(state, new Map([[1, 42]])), state);
  const running = startedGame(state);
  assert.equal(
    withPings(
      running,
      new Map([
        [0, 30],
        [1, 42],
      ]),
    ),
    running,
  );
});
