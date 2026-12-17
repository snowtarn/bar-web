// A logged-in lobby session with its scrubbed log and event files: what the lobby commands
// (cli.ts) starts from. The account comes from the environment (see cli.ts);
// nothing of it is ever printed or written.

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { LobbyConnection } from "./connection.ts";
import type { Context } from "./lobby-context.ts";
import { passwordHash } from "./protocol.ts";
import type { Scrubber } from "./scrub.ts";
import { LobbySession } from "./session.ts";

const HOST = process.env.BAR_LOBBY_HOST ?? "server4.beyondallreason.info";
const PORT = Number(process.env.BAR_LOBBY_PORT ?? 8200);
const LOBBY_NAME = "SpectatorClient 0.1";
// BAR_LOBBY_RELAY: a relay's ws(s):// address (tools/bar-relay) to reach the lobby through, with
// BAR_LOBBY_RELAY_ORIGIN the page origin it allows.
const RELAY = relayOf(process.env.BAR_LOBBY_RELAY, process.env.BAR_LOBBY_RELAY_ORIGIN);

export async function open(outDir: string, scrubber: Scrubber): Promise<Context> {
  const user = requireEnv("BAR_LOBBY_NAME");
  const password = requireEnv("BAR_LOBBY_PASSWORD");
  scrubber.add(process.env.BAR_LOBBY_USERNAME ?? "");
  scrubber.add(user);
  scrubber.add(password);
  const logFile = join(outDir, "lobby.log");
  const eventFile = join(outDir, "events.jsonl");
  const log = (message: string) =>
    appendFileSync(logFile, `${new Date().toISOString()} ${scrubber.scrub(message)}\n`);
  const event = (kind: string, data: object = {}) =>
    appendFileSync(
      eventFile,
      `${scrubber.scrub(JSON.stringify({ t: Date.now(), kind, ...data }))}\n`,
    );
  event("connect", {
    host: HOST,
    port: PORT,
    ...(RELAY ? { relay: RELAY.url } : {}),
  });
  const connection = await LobbyConnection.connect({
    host: HOST,
    port: PORT,
    log,
    ...(RELAY ? { relay: RELAY } : {}),
  });
  const session = new LobbySession(connection, log);
  try {
    const name = await session.login({
      user,
      passwordHash: passwordHash(password),
      lobbyName: LOBBY_NAME,
      clientId: requireEnv("BAR_LOBBY_CLIENT_ID"),
    });
    scrubber.add(name);
    event("logged-in");
    return { session, scrubber, log, event, user: name };
  } catch (error) {
    connection.close();
    throw error;
  }
}

export function relayOf(
  url: string | undefined,
  origin: string | undefined,
): { url: string; origin: string } | undefined {
  if (!url) return undefined;
  return { url, origin: origin ?? "http://localhost" };
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
