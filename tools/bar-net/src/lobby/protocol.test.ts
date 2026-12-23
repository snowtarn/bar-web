import assert from "node:assert/strict";
import { test } from "node:test";
import {
  battleStatus,
  changeStatus,
  loginCommand,
  newClientId,
  newScriptPassword,
  parseBattleOpened,
  parseClientStatus,
  parseLine,
  parseUpdateBattleInfo,
  parseUser,
  passwordHash,
  readStatus,
  redact,
  roomSide,
  roomSides,
  SPECTATOR_STATUS,
  startScript,
} from "./protocol.ts";

test("a line splits into command and arguments", () => {
  assert.deepEqual(parseLine("PONG\r"), { command: "PONG", args: "" });
  assert.deepEqual(parseLine("ACCEPTED someone"), { command: "ACCEPTED", args: "someone" });
});

test("BATTLEOPENED: words, then tab-separated engine, map, title and game", () => {
  const battle = parseBattleOpened(
    "42 0 0 Host[01] 1.2.3.4 8452 16 0 0 -123\tRecoil\t2026.09.03\tAll That Glitters v2.2\tTeam game\tBeyond All Reason test-1-abc\t__battle__42",
  );
  assert.deepEqual(battle, {
    id: 42,
    founder: "Host[01]",
    ip: "1.2.3.4",
    port: 8452,
    maxPlayers: 16,
    passworded: false,
    engineName: "Recoil",
    engineVersion: "2026.09.03",
    mapName: "All That Glitters v2.2",
    title: "Team game",
    gameName: "Beyond All Reason test-1-abc",
  });
});

test("UPDATEBATTLEINFO keeps spaces in the map name", () => {
  assert.deepEqual(parseUpdateBattleInfo("42 3 1 -123 Map With Spaces 1.0"), {
    id: 42,
    spectatorCount: 3,
    locked: true,
    mapName: "Map With Spaces 1.0",
  });
});

test("CLIENTSTATUS: in game, away, rank, admin and bot bits", () => {
  assert.deepEqual(parseClientStatus("Host 65"), {
    user: "Host",
    inGame: true,
    away: false,
    rank: 1,
    admin: false,
    bot: true,
  });
  assert.deepEqual(parseClientStatus("Player 30"), {
    user: "Player",
    inGame: false,
    away: true,
    rank: 8, // bits 2-4 are 7; 30 also has the away bit
    admin: false,
    bot: false,
  });
});

test("a battle status: parts are read and changed, the rest kept", () => {
  const status = Number(battleStatus({ ready: false, team: 3, ally: 1, player: true }));
  assert.deepEqual(readStatus(status), { ready: false, team: 3, ally: 1, player: true, side: 0 });
  const changed = changeStatus(status, { ready: true, ally: 17, team: 20, side: 1 });
  assert.deepEqual(readStatus(changed), {
    ready: true,
    team: 20,
    ally: 17,
    player: true,
    side: 1,
  });
  assert.equal(changed & (3 << 22), 1 << 22); // the sync bits stay
  assert.equal(readStatus(changeStatus(changed, { player: false })).player, false);
  assert.equal(readStatus(changeStatus(changed, { team: 2 })).side, 1);
});

test("ADDUSER gives the country", () => {
  assert.deepEqual(parseUser("Bob SE 1234 5"), { name: "Bob", country: "SE" });
});

test("LOGIN carries the base64 MD5 of the password, never the password", () => {
  assert.equal(passwordHash("secret"), "Xr4ilOzQ4PCOq3aQ0qbuaQ==");
  const login = loginCommand("me", passwordHash("secret"), "Client 1", "aa bb");
  assert.equal(login, "LOGIN me Xr4ilOzQ4PCOq3aQ0qbuaQ== 0 * Client 1\taa bb\tb sp");
  assert.ok(!login.includes("secret"));
});

test("redact hides the hash of a login and leaves other commands", () => {
  assert.equal(redact(loginCommand("me", "Xr4i==", "Client 1", "aa bb")), "LOGIN me <hash>");
  assert.equal(redact("PING"), "PING");
  assert.equal(redact("JOINBATTLE 93 roompw 12345"), "JOINBATTLE 93 <password> <script password>");
});

test("the spectator status has only the sync bit", () => {
  assert.equal(SPECTATOR_STATUS, "4194304");
});

test("the start script names the server and our script password", () => {
  const script = startScript({ ip: "1.2.3.4", port: 8452 }, "me", "pw");
  assert.match(script, /HostIP=1\.2\.3\.4;/);
  assert.match(script, /HostPort=8452;/);
  assert.match(script, /IsHost=0;/);
  assert.match(script, /MyPlayerName=me;/);
  assert.match(script, /MyPasswd=pw;/);
});

test("a new client ID has BAR's shape (32 and 16 hex digits), a script password only digits", () => {
  assert.match(newClientId(), /^[0-9a-f]{32} [0-9a-f]{16}$/);
  assert.notEqual(newClientId(), newClientId());
  assert.match(newScriptPassword(), /^\d{2,20}$/);
});

test("a room's faction is its side number; Legion is one only where the room has it", () => {
  assert.equal(roomSide("Armada", roomSides(false)), 0);
  assert.equal(roomSide("Cortex", roomSides(false)), 1);
  assert.equal(roomSide("Legion", roomSides(true)), 2);
  assert.throws(() => roomSide("Legion", roomSides(false)), /no faction Legion/);
});
