import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LobbyConnection } from "./connection.ts";
import type { Context } from "./lobby-context.ts";
import { AI_STATUS, PLAYER_STATUS } from "./private-room.ts";
import { passwordHash } from "./protocol.ts";
import { Scrubber } from "./scrub.ts";
import { LobbySession } from "./session.ts";
import { playVsAi } from "./vs-ai.ts";

const ME = "tester";
const MANAGER = "Host[EU1]";
const INSTANCE = "Host[EU1][001]";
const ROOM_PASSWORD = "qwrt";
const BATTLE = `7 0 0 ${INSTANCE} 10.0.0.1 8452 16 1 0 -1\tRecoil\t2026.09.03\tSome Map 1.0\tPrivate\tBeyond All Reason test-1-abc`;

// A lobby and its autohost as far as a private game against an AI needs them: what the client
// sent is kept in `received`, the answers come as BAR's servers give them.
function fakeLobby(received: string[]): net.Server {
  return net.createServer((socket) => {
    const say = (line: string) => socket.write(`${line}\n`);
    say("TASSERVER 0.38 * 8201 0");
    let partial = "";
    socket.on("data", (chunk) => {
      const lines = (partial + chunk.toString()).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        received.push(line);
        answer(line, say);
      }
    });
  });
}

// The autohost moves the player to team 1, ally team 1 and clears its ready flag, as BAR's does.
const MOVED = 4194304 + 1024 + 64 + 4;

let ready = false;

function answer(line: string, say: (line: string) => void): void {
  if (line.startsWith("LOGIN ")) {
    for (const reply of [`ACCEPTED ${ME}`, `ADDUSER ${MANAGER} ?? 0 1 SPADS`, "LOGININFOEND"])
      say(reply);
  } else if (line === `SAYPRIVATE ${MANAGER} !privatehost`) {
    say(
      `SAIDPRIVATE ${MANAGER} Starting a new private instance in ${MANAGER} cluster (name=${INSTANCE}, password=${ROOM_PASSWORD})`,
    );
    say(`BATTLEOPENED ${BATTLE}`);
  } else if (line.startsWith(`JOINBATTLE 7 ${ROOM_PASSWORD} `)) {
    for (const reply of [
      "JOINBATTLE 7 -1",
      `JOINEDBATTLE 7 ${ME}`,
      "REQUESTBATTLESTATUS",
      `SAIDBATTLEEX ${INSTANCE} Hi ${ME}! Current battle type is team.`,
    ])
      say(reply);
  } else if (line === `SAYBATTLE !boss ${ME}`) {
    say(`SAIDBATTLEEX ${INSTANCE} Boss mode enabled for ${ME}`);
  } else if (line.startsWith("MYBATTLESTATUS ")) {
    ready = line.split(" ")[1] === String(MOVED + 2);
    say(
      `CLIENTBATTLESTATUS ${ME} ${line.split(" ")[1] === String(MOVED + 2) ? MOVED + 2 : MOVED} 255`,
    );
  } else if (line === "SAYBATTLE !cv start" && ready) {
    say(`CLIENTSTATUS ${INSTANCE} 1`);
  } else if (line === "SAYBATTLE !stop") {
    say(`CLIENTSTATUS ${INSTANCE} 0`);
  }
}

async function contextFor(port: number, logLines: string[]): Promise<Context> {
  const scrubber = new Scrubber();
  const log = (message: string) => logLines.push(scrubber.scrub(message));
  const connection = await LobbyConnection.connect({ host: "127.0.0.1", port, log });
  const session = new LobbySession(connection, log);
  const user = await session.login({
    user: ME,
    passwordHash: passwordHash("pw"),
    lobbyName: "t",
    clientId: "1 2",
  });
  return { session, scrubber, log, event: () => {}, user };
}

// An engine command that leaves at once.
function quickEngine(): { dir: string; run: string } {
  const dir = mkdtempSync(join(tmpdir(), "bar-net-vs-ai-"));
  const run = join(dir, "engine.sh");
  writeFileSync(run, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  return { dir, run };
}

test("a private game against SimpleAI is asked for, set up, started and left as BAR's lobby does", async () => {
  const received: string[] = [];
  const logLines: string[] = [];
  const server = fakeLobby(received);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  const context = await contextFor(port, logLines);
  const { dir, run } = quickEngine();
  await playVsAi(context, {
    manager: MANAGER,
    engineVersion: "2026.09.03",
    ai: "SimpleAI",
    outDir: dir,
    run,
    stopAfterMs: 100,
  });
  context.session.exit();
  await until(() => received.includes("EXIT"));
  server.close();

  const sent = received.filter((line) => !line.startsWith("LOGIN ") && line !== "PING");
  assert.deepEqual(sent.map(withoutScriptPassword), [
    `SAYPRIVATE ${MANAGER} !privatehost`,
    `JOINBATTLE 7 ${ROOM_PASSWORD} <script password>`,
    `MYBATTLESTATUS ${PLAYER_STATUS} 255`,
    `SAYBATTLE !boss ${ME}`,
    "SAYBATTLE !autobalance off",
    `ADDBOT SimpleAI1 ${AI_STATUS} 16711680 SimpleAI`,
    `MYBATTLESTATUS ${MOVED + 2} 255`,
    "SAYBATTLE !cv start",
    "SAYBATTLE !stop",
    "LEAVEBATTLE",
    "EXIT",
  ]);
  assert.ok(logLines.length > 0);
  assert.ok(
    !logLines.some((line) => line.includes(ROOM_PASSWORD)),
    "the room's password is scrubbed",
  );
});

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
}

function withoutScriptPassword(line: string): string {
  return line.replace(/^(JOINBATTLE \S+ \S+) \S+$/, "$1 <script password>");
}
