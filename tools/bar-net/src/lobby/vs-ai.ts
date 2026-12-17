// bar-lobby vs-ai: a private game against an AI on BAR's autohosts (private-room.ts has the
// lobby's steps), with our engine as the player: a command run on the client start script once
// the autohost is in game, the machine's lock held from before the start until we have left, the
// room kept in a file (mode 600) for a later attempt. Nobody else may be in the room: if anyone
// joins, the engine is stopped and we leave.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BattleView } from "./battles.ts";
import type { Context } from "./lobby-context.ts";
import {
  clientScript,
  hostRoom,
  type RoomKeeper,
  STOP_AFTER_MS,
  startGame,
  stopIfRunning,
  strangers,
} from "./private-room.ts";
import type { PrivateInstance } from "./protocol.ts";
import { prepare, runEngine, takeLock } from "./steps.ts";

export interface VsAiOptions {
  manager: string; // the cluster manager to ask, e.g. Host[EU1]
  engineVersion: string;
  ai: string; // the AI's short name as the game lists it (SimpleAI, BARb)
  outDir: string;
  run: string; // the engine command (gets the start script's path)
  prepare?: string; // run before the join, with the battle's game version and map
  roomFile?: string; // where the room is kept (fileKeeper)
  lock?: string; // the machine's heavy lock, held from before the start until we have left
  stopAfterMs?: number; // how long after the engine has left to wait before "!stop" (20 s)
}

export async function playVsAi(context: Context, options: VsAiOptions): Promise<void> {
  const room = await hostRoom(context, {
    manager: options.manager,
    engineVersion: options.engineVersion,
    ai: options.ai,
    prepare: prepareCommand(context, options.prepare),
    keeper: options.roomFile ? fileKeeper(options.roomFile) : undefined,
  });
  const lock = options.lock ? await takeLock(context, options.lock) : undefined;
  try {
    if (strangers(context, room.battle).length > 0) throw new Error("someone else is in the room");
    await startGame(context, room.battle);
    await playUntilEngineExits(context, room.battle, clientScript(context, room), options);
    await stopIfRunning(context, room.battle, options.stopAfterMs ?? STOP_AFTER_MS);
  } finally {
    context.session.leave();
    context.event("left");
    await lock?.release();
  }
}

// The --prepare command as the room's prepare step (none without one).
export function prepareCommand(
  context: Context,
  command: string | undefined,
): ((battle: BattleView) => Promise<void>) | undefined {
  return command ? (battle) => prepare(context, command, battle) : undefined;
}

// The room kept in `file` (mode 600).
export function fileKeeper(file: string): RoomKeeper {
  return {
    save: (room) => writeFileSync(file, JSON.stringify(room), { mode: 0o600 }),
    load: () =>
      existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as PrivateInstance) : undefined,
  };
}

async function playUntilEngineExits(
  context: Context,
  battle: BattleView,
  script: string,
  options: VsAiOptions,
): Promise<void> {
  const scriptPath = join(options.outDir, "script.txt");
  writeFileSync(scriptPath, script, { mode: 0o600 });
  try {
    const current = context.session.battles.get(battle.id) ?? battle;
    await runEngine(context, options.run, scriptPath, current, () => {
      const others = strangers(context, battle);
      if (others.length > 0) context.event("stranger", { count: others.length });
      return others.length > 0;
    });
  } finally {
    rmSync(scriptPath, { force: true });
  }
}
