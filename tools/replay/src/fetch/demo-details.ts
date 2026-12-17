// A replay's details from the demo file alone, for a replay BAR's service does not know:
// what the line `replay fetch` prints (fetch.ts) takes from the demo header and its start script.
import { startScript } from "../../../../pages/player/data/demo.mjs";
import type { Person } from "./bar-replays.ts";

const UNIX_TIME_AT = 296; // i64, seconds since 1970 when the game started
const GAME_TIME_AT = 312; // i32, seconds of game time

/** What the demo says of a game: when it started, how long it ran, who was in it. */
export interface DemoGame {
  startTime: string | null;
  durationMs: number | null;
  people: Person[];
}

const field = (block: string, key: string) =>
  new RegExp(`^\\s*${key}\\s*=\\s*([^;]*);`, "im").exec(block)?.[1]?.trim();

/** The players and spectators of a start script: name, and the account id where it has one. */
export function peopleOfScript(script: string): Person[] {
  const people: Person[] = [];
  for (const [, block] of script.matchAll(/\[PLAYER\d+\]\s*\{([^}]*)\}/gi)) {
    const name = field(block as string, "name");
    if (!name) continue;
    const accountId = Number(field(block as string, "accountid"));
    people.push(accountId > 0 ? { name, userId: accountId } : { name });
  }
  return people;
}

export function demoGame(demo: Uint8Array): DemoGame {
  const view = new DataView(demo.buffer, demo.byteOffset, demo.byteLength);
  const unix = Number(view.getBigUint64(UNIX_TIME_AT, true));
  const seconds = view.getInt32(GAME_TIME_AT, true);
  return {
    startTime: unix > 0 ? new Date(unix * 1000).toISOString() : null,
    durationMs: seconds > 0 ? seconds * 1000 : null,
    people: peopleOfScript(startScript(demo)),
  };
}
