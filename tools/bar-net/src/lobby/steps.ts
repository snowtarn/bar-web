// The steps bar-lobby's commands share: a logged-in session with its log, the --prepare command,
// the machine's lock, and the engine command, each run while the session keeps answering the lobby.

import { type ChildProcess, spawn } from "node:child_process";
import { withoutAccount } from "./account-env.ts";
import type { BattleView } from "./battles.ts";
import type { Context } from "./lobby-context.ts";
import { type HeldLock, holdLock } from "./lock.ts";

// What the --prepare and --run commands learn of the battle: its game version and map as the
// lobby names them, and when it was seen to start (ms since epoch; empty if not seen).
export function battleEnv(battle: BattleView): Record<string, string> {
  return {
    BATTLE_GAME: battle.gameName,
    BATTLE_MAP: battle.mapName,
    BATTLE_STARTED_AT: String(battle.startedAt ?? ""),
  };
}

// Runs the --prepare command for the chosen battle while the session keeps answering the lobby.
export async function prepare(
  context: Context,
  command: string,
  battle: BattleView,
): Promise<void> {
  context.event("prepare-start", { game: battle.gameName, map: battle.mapName });
  const child = spawn(command, [], {
    stdio: "inherit",
    env: { ...withoutAccount(process.env), ...battleEnv(battle) },
  });
  const code = await whileRunning(context, child);
  context.event("prepare-exit", { code });
  if (code !== 0) throw new Error(`--prepare failed (exit ${code}); nothing joined`);
}

export async function takeLock(context: Context, file: string): Promise<HeldLock> {
  context.event("lock-wait");
  const lock = await holdLock(file, () => context.session.idle(1_000));
  context.event("lock-held");
  return lock;
}

// Runs the engine command while the session keeps answering the lobby, with battleEnv's variables;
// stops it (SIGTERM) when `stop` says so.
export async function runEngine(
  context: Context,
  run: string,
  scriptPath: string,
  battle: BattleView,
  stop?: () => boolean,
): Promise<void> {
  const child = spawn(run, [scriptPath], {
    stdio: "inherit",
    env: { ...process.env, ...battleEnv(battle) },
  });
  context.event("engine-start", { pid: child.pid });
  context.event("engine-exit", { code: await whileRunning(context, child, stop) });
}

// Waits for `child` to exit while the session keeps answering the lobby; its exit code (null:
// it did not start, or a signal ended it). Ends it early when `stop` says so.
export async function whileRunning(
  context: Context,
  child: ChildProcess,
  stop?: () => boolean,
): Promise<number | null> {
  let exited = false;
  const done = new Promise<number | null>((resolve) => {
    const end = (code: number | null) => {
      exited = true;
      resolve(code);
    };
    child.on("exit", end);
    child.on("error", () => end(null));
  });
  while (!exited) {
    await context.session.idle(1_000);
    if (!exited && stop?.()) child.kill("SIGTERM");
  }
  return done;
}
