import assert from "node:assert/strict";
import { test } from "node:test";
import { type WebSocket as Peer, WebSocketServer } from "ws";
import { passwordHash } from "../lobby/protocol.ts";
import { logIn, type PageLobby, type PageLobbyOptions } from "./page-lobby.ts";
import { openRelayLink, relayLobbyUrl } from "./relay-link.ts";

const ME = "tester";
const QUEUED = "waiter"; // an account the lobby's login throttle holds back a while
const SILENT = "nobody"; // an account whose login the lobby never answers
const HASH = passwordHash("pw");
const RUNNING = `5 0 0 Host[EU2][1] 1.2.3.4 8452 16 0 0 -1\tRecoil\t2026.09.03\tSome Map 1.0\t8v8\tBeyond All Reason test-1-abc`;

const OPEN = `6 0 0 Host[EU2][2] 1.2.3.5 8452 16 0 0 -1\tRecoil\t2026.09.03\tSome Map 1.0\t4v4\tBeyond All Reason test-1-abc`;

// A relay with BAR's lobby behind it, as far as a login and a spectate need: what the page sent
// is kept in `received`.
async function fakeRelay(received: string[]) {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => server.once("listening", resolve));
  server.on("connection", (peer: Peer) => {
    const say = (line: string) => peer.send(Buffer.from(`${line}\n`));
    say("TASSERVER 0.38 * 8201 0");
    peer.on("message", (data) => {
      for (const line of String(data).split("\n").filter(Boolean)) {
        received.push(line);
        answer(line, say);
      }
    });
  });
  const { port } = server.address() as { port: number };
  return { server, relay: `http://127.0.0.1:${port}` };
}

function stop(server: WebSocketServer): void {
  for (const client of server.clients) client.terminate();
  server.close();
}

function answer(line: string, say: (line: string) => void): void {
  if (line.startsWith(`LOGIN ${ME} ${HASH} `))
    for (const reply of [
      `ACCEPTED ${ME}`,
      `BATTLEOPENED ${RUNNING}`,
      `BATTLEOPENED ${OPEN}`,
      "CLIENTSTATUS Host[EU2][1] 1",
      "ADDUSER Host[EU2][2] ?? 7 1",
      "LOGININFOEND",
    ])
      say(reply);
  else if (line.startsWith(`LOGIN ${QUEUED} ${HASH} `))
    for (const reply of ["QUEUED", `ACCEPTED ${QUEUED}`, "LOGININFOEND"]) say(reply);
  else if (line.startsWith(`LOGIN ${SILENT} `)) return;
  else if (line.startsWith("LOGIN ")) say("DENIED Invalid password");
  else if (line.startsWith("JOINBATTLE 5 pw ")) say("JOINBATTLE 5 -1");
  else if (line.startsWith("JOINBATTLE 5 empty ")) {
    say("JOINBATTLE 5 -1");
    say(`CLIENTBATTLESTATUS ${ME} 0 0`);
    say("SETSCRIPTTAGS game/modoptions/experimentallegionfaction=1");
    say("SAIDBATTLEEX Host[EU2][1] * Hi! Current battle type is team.");
  } else if (line.startsWith("JOINBATTLE 6 empty ")) {
    say("JOINBATTLE 6 -1");
    say("REQUESTBATTLESTATUS");
    say('SAIDBATTLEEX Host[EU2][2] * rival called a vote for command "forcestart" [!vote y]');
  } else if (line.startsWith("MYBATTLESTATUS ")) {
    say(`CLIENTBATTLESTATUS ${ME} ${line.slice(15)}`);
  } else if (line.startsWith("SAYBATTLE ")) say(`SAIDBATTLE ${ME} ${line.slice(10)}`);
}

function options(connected: { count: number }, prepared: string[] = []): PageLobbyOptions {
  return {
    lobbyName: "test",
    engineVersions: ["2026.09.03"],
    ais: ["SimpleAI"],
    manager: "Host[EU1]",
    prepare: async (battle) => {
      prepared.push(`${battle.gameName} | ${battle.mapName}`);
    },
    connections: () => connected.count,
    log: () => {},
    event: () => {},
  };
}

// Teiserver's way with a login: it ends the account's earlier one and closes its connection.
function endLogin(server: WebSocketServer, reason: string): void {
  for (const peer of server.clients) {
    peer.send(Buffer.from(`s.system.disconnect ${reason}\n`));
    peer.close();
  }
}

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("timed out");
}

const account = (passwordHash = HASH, user = ME) => ({ user, passwordHash, clientId: "a b" });

test("the relay's /lobby address follows its scheme", () => {
  assert.equal(relayLobbyUrl("https://relay.example"), "wss://relay.example/lobby");
  assert.equal(relayLobbyUrl("http://localhost:8095"), "ws://localhost:8095/lobby");
});

test("a refused login closes the link and says why", async (t) => {
  const { server, relay } = await fakeRelay([]);
  t.after(() => stop(server));
  const link = await openRelayLink(relay, () => {});
  await assert.rejects(logIn(link, account("wrong"), options({ count: 0 })), {
    reason: "wrong_details",
  });
});

test("a relay that is gone, or that closes before the lobby answers, is no connection", async (t) => {
  const { server, relay } = await fakeRelay([]);
  t.after(() => stop(server));
  const link = await openRelayLink(relay, () => {});
  const login = logIn(link, account(HASH, SILENT), options({ count: 0 }));
  stop(server);
  await assert.rejects(login, { reason: "no_connection" });
  await assert.rejects(
    openRelayLink(relay, () => {}),
    { reason: "no_connection" },
  );
});

test("a login the lobby queues is accepted once the lobby lets it through", async (t) => {
  const { server, relay } = await fakeRelay([]);
  t.after(() => stop(server));
  const link = await openRelayLink(relay, () => {});
  const lobby = await logIn(link, account(HASH, QUEUED), options({ count: 0 }));
  assert.equal(lobby.user, QUEUED);
  await lobby.logout();
});

test("a login the server ended is told from a connection it dropped", async (t) => {
  const { server, relay } = await fakeRelay([]);
  t.after(() => stop(server));
  const loggedIn = async () =>
    logIn(await openRelayLink(relay, () => {}), account(), options({ count: 0 }));

  const takenOver = await loggedIn();
  endLogin(server, "Logged out");
  assert.equal(await takenOver.ended, "the lobby closed the connection");
  assert.equal(takenOver.loggedOutByServer(), true);

  const asleep = await loggedIn();
  endLogin(server, "Heartbeat");
  await asleep.ended;
  assert.equal(asleep.loggedOutByServer(), false);
});

test("after a reload: the battle's start is known again, and its room is joined again with its password", async (t) => {
  const received: string[] = [];
  const { server, relay } = await fakeRelay(received);
  t.after(() => stop(server));
  const connected = { count: 0 };
  const lobby = await logIn(await openRelayLink(relay, () => {}), account(), options(connected));
  t.after(() => lobby.logout());
  assert.equal((await lobby.battles()).battles[0]?.gameSeconds, undefined);
  lobby.knowStart(5, Date.now() - 90_000);
  const seconds = (await lobby.battles()).battles[0]?.gameSeconds ?? 0;
  assert.ok(seconds >= 90 && seconds < 120, `${seconds} s`);

  await lobby.rejoin(5, { password: "pw", ours: false });
  const ready = await until(lobby.state, (s) => s.phase === "ready");
  assert.equal(ready.kind, "rejoin");
  assert.match(lobby.route(ready.route ?? "")?.script ?? "", new RegExp(`MyPlayerName=${ME};`));
  connected.count = 1;
  await lobby.leave();
  await until(
    async () => received,
    (lines) => lines.includes("LEAVEBATTLE"),
  );
  const sent = received.filter((line) => !line.startsWith("LOGIN ") && line !== "PING");
  assert.deepEqual(
    sent.map((line) => line.replace(/^(JOINBATTLE 5 pw) \d+$/, "$1 <script password>")),
    ["JOINBATTLE 5 pw <script password>", "LEAVEBATTLE"],
  );
});

test("logged in through the relay: the list, a spectate with its route, leave and logout", async (t) => {
  const received: string[] = [];
  const { server, relay } = await fakeRelay(received);
  t.after(() => stop(server));
  const prepared: string[] = [];
  const connected = { count: 0 };
  const lobby: PageLobby = await logIn(
    await openRelayLink(relay, () => {}),
    account(),
    options(connected, prepared),
  );
  t.after(() => lobby.logout());
  assert.equal(lobby.user, ME);
  const list = await lobby.battles();
  assert.deepEqual(
    list.battles.map((b) => [b.id, b.running, b.joinable]),
    [
      [5, true, true],
      [6, false, false],
    ],
  );

  await lobby.spectate(5);
  const ready = await until(lobby.state, (s) => s.phase === "ready");
  assert.deepEqual(prepared, ["Beyond All Reason test-1-abc | Some Map 1.0"]);
  const route = lobby.route(ready.route ?? "");
  assert.equal(route?.host, "1.2.3.4");
  assert.equal(route?.port, 8452);
  assert.match(route?.script ?? "", new RegExp(`MyPlayerName=${ME};`));
  assert.deepEqual(JSON.parse(route?.battle ?? "{}"), {
    game: "Beyond All Reason test-1-abc",
    map: "Some Map 1.0",
    engine: "2026.09.03",
  });
  assert.throws(() => lobby.say("  "), /nothing to say/);
  lobby.say("hello  room");
  const room = await until(
    async () => lobby.room(),
    (r) => (r?.lines ?? []).some((l) => l.text === "hello  room"),
  );
  assert.deepEqual(
    room?.members.map((m) => [m.name, m.kind]),
    [
      ["Host[EU2][1]", "host"],
      [ME, "spectator"],
    ],
  );
  assert.equal(room?.map, "Some Map 1.0");
  assert.deepEqual(room?.factions, ["Armada", "Cortex", "Legion"]);
  const host = room?.lines.find((l) => l.host);
  assert.deepEqual([host?.ex, host?.text], [true, "* Hi! Current battle type is team."]);
  assert.deepEqual(lobby.room(room?.said)?.lines, [], "only the lines after the number asked for");

  connected.count = 1;
  assert.equal((await lobby.leave()).phase, "idle", "left once leave resolves");
  assert.equal(lobby.route(ready.route ?? ""), undefined, "the route is closed");
  assert.equal(lobby.room(), undefined, "no room once left");
  assert.throws(() => lobby.say("hi"), /not in a room/);

  await lobby.logout();
  assert.equal(await lobby.ended, "logged out");
  const sent = received.filter((line) => !line.startsWith("LOGIN ") && line !== "PING");
  assert.deepEqual(
    sent.map((line) => line.replace(/^(JOINBATTLE 5 empty) \d+$/, "$1 <script password>")),
    [
      "JOINBATTLE 5 empty <script password>",
      "SAYBATTLE !joinas spec",
      "SAYBATTLE hello  room",
      "LEAVEBATTLE",
      "EXIT",
    ],
  );
});

test("a room joined as a spectator has us as a spectator in it", async (t) => {
  const { server, relay } = await fakeRelay([]);
  const lobby = await logIn(await openRelayLink(relay, () => {}), account(), options({ count: 0 }));
  t.after(() => stop(server));
  t.after(() => lobby.logout());
  await lobby.join(6, undefined, { spectator: true });
  await until(lobby.state, (s) => s.phase === "room");
  await until(
    async () => lobby.room()?.members.find((m) => m.name === ME),
    (m) => m?.kind === "spectator",
  );
});

test("in a room as a player: ready, team and play or spectate follow the user, votes are answered", async (t) => {
  const received: string[] = [];
  const { server, relay } = await fakeRelay(received);
  t.after(() => stop(server));
  const lobby = await logIn(await openRelayLink(relay, () => {}), account(), options({ count: 0 }));
  t.after(() => lobby.logout());
  await lobby.join(6);
  await until(lobby.state, (s) => s.phase === "room");
  const mine = () => lobby.room()?.members.find((m) => m.name === ME);

  lobby.setStatus({ ally: 1 });
  await until(
    async () => mine(),
    (m) => m?.ally === 1,
  );
  lobby.setStatus({ ready: true });
  await until(
    async () => mine(),
    (m) => m?.ready === true,
  );
  assert.deepEqual([mine()?.kind, mine()?.team, mine()?.ally], ["player", 0, 1]);
  lobby.setStatus({ player: false });
  await until(
    async () => mine(),
    (m) => m?.kind === "spectator",
  );
  lobby.setStatus({ player: true, ally: 0 });
  await until(
    async () => mine(),
    (m) => m?.kind === "player" && m.ally === 0,
  );

  const vote = (
    await until(
      async () => lobby.room(),
      (r) => r?.vote !== undefined,
    )
  )?.vote;
  assert.deepEqual([vote?.caller, vote?.command], ["rival", "forcestart"]);
  lobby.vote("no");
  await until(
    async () => received,
    (sent) => sent.includes("SAYBATTLE !vote n"),
  );
  await until(
    async () => lobby.room(),
    (r) => r?.vote?.mine === "no",
  );
});

test("room changes and votes are refused when there is no room or no vote", async (t) => {
  const { server, relay } = await fakeRelay([]);
  t.after(() => stop(server));
  const lobby = await logIn(await openRelayLink(relay, () => {}), account(), options({ count: 0 }));
  t.after(() => lobby.logout());
  assert.throws(() => lobby.setStatus({ ready: true }), /not in a room/);
  assert.throws(() => lobby.vote("yes"), /no vote is running/);
});
