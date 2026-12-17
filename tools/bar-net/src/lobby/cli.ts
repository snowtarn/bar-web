#!/usr/bin/env node
// bar-lobby: log in to a Spring lobby, list its battles, or join one as spectator and run an
// engine on the start script. The account comes from BAR_LOBBY_NAME (the name in the lobby),
// BAR_LOBBY_PASSWORD, BAR_LOBBY_CLIENT_ID (two random hex hashes, fixed per installation) and
// BAR_LOBBY_USERNAME (the account's e-mail, only scrubbed from logs);
// give them with `sops exec-env`. None of them is ever printed or written.
//
//   bar-lobby list --out battles.json
//   bar-lobby vs-ai --engine-version V --out-dir DIR --run CMD [--manager Host[EU1]] [--ai SimpleAI]
//             [--prepare CMD] [--lock FILE] [--room-file FILE]
// vs-ai: a private (passworded) game of ours against an AI, as BAR's lobby hosts one (vs-ai.ts);
// CMD runs our engine as the player on the client start script, like spectate's.
//   bar-lobby spectate --engine-version V --out-dir DIR --run CMD
//             [--battle ID | --running | --watch-start [--delay S]]
//             [--max-wait S] [--launch-delay S] [--maps FILE] [--prepare CMD] [--lock FILE]
// --maps: a file naming the maps we have, one per line; only battles on them are chosen.
// --prepare: a command run once the battle is chosen, before the lock and the join, with the
// battle's game version and map in BATTLE_GAME and BATTLE_MAP and without the account's
// variables (scripts/prepare-content.sh puts them on the data host); if it fails, nothing is joined.
// --lock: a flock(1) file (the machine's heavy lock) taken once the battle is chosen and held
// until we have left it: the join waits for the lock, so the spectator joins only when its
// engine can start at once (a joined spectator whose engine waits would be absent in the game).
// `spectate` writes DIR/lobby.log (scrubbed) and DIR/events.jsonl, writes the start script to
// DIR/script.txt (mode 600) for as long as CMD runs (CMD gets its path as its argument), and
// deletes it afterwards; CMD's environment has BATTLE_GAME, BATTLE_MAP and BATTLE_STARTED_AT (battleEnv). CMD starts --launch-delay seconds (default 5) after "!joinas spec": the
// autohost must first add our name and script password to the running game, or the game server
// refuses the connection ("User name not authorized to connect").

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type BattleView, type SpectateFilter, spectatable } from "./battles.ts";
import { open } from "./context.ts";
import type { Context } from "./lobby-context.ts";
import { startScript } from "./protocol.ts";
import { Scrubber } from "./scrub.ts";
import { prepare, runEngine, takeLock } from "./steps.ts";
import { playVsAi } from "./vs-ai.ts";

const scrubber = new Scrubber();

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      "out-dir": { type: "string" },
      "engine-version": { type: "string" },
      run: { type: "string" },
      battle: { type: "string" },
      running: { type: "boolean" },
      "watch-start": { type: "boolean" },
      delay: { type: "string", default: "0" },
      "launch-delay": { type: "string", default: "5" },
      maps: { type: "string" },
      "max-wait": { type: "string", default: "3600" },
      lock: { type: "string" },
      prepare: { type: "string" },
      manager: { type: "string", default: "Host[EU1]" },
      "room-file": { type: "string" },
      ai: { type: "string", default: "SimpleAI" },
    },
  });
  const outDir = values["out-dir"] ?? ".";
  mkdirSync(outDir, { recursive: true });
  const context = await open(outDir, scrubber);
  try {
    if (positionals[0] === "list") await list(context, values.out ?? join(outDir, "battles.json"));
    else if (positionals[0] === "spectate") await spectate(context, outDir, values);
    else if (positionals[0] === "vs-ai") await vsAi(context, outDir, values);
    else throw new Error("usage: bar-lobby list|spectate|vs-ai ...");
  } finally {
    context.session.exit();
    context.event("exit");
  }
}

async function list(context: Context, out: string): Promise<void> {
  await context.session.idle(3_000);
  const battles = context.session.battles.list().map(summary);
  writeFileSync(out, `${JSON.stringify(battles, null, 2)}\n`);
  console.log(JSON.stringify(versionCounts(battles), null, 2));
}

function summary(battle: BattleView) {
  const { ip, port, users, ...rest } = battle;
  return { ...rest, userCount: users.length };
}

function versionCounts(battles: ReturnType<typeof summary>[]) {
  const counts: Record<string, number> = {};
  for (const battle of battles) {
    const key = `${battle.engineVersion} | ${battle.gameName}${battle.running ? " | running" : ""}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return { battles: battles.length, counts };
}

type Values = Record<string, string | boolean | undefined>;

async function vsAi(context: Context, outDir: string, values: Values): Promise<void> {
  const engineVersion = String(values["engine-version"] ?? "");
  const run = String(values.run ?? "");
  if (!engineVersion || !run) throw new Error("vs-ai needs --engine-version and --run");
  await playVsAi(context, {
    manager: String(values.manager),
    engineVersion,
    ai: String(values.ai),
    outDir,
    run,
    prepare: values.prepare ? String(values.prepare) : undefined,
    lock: values.lock ? String(values.lock) : undefined,
    roomFile: values["room-file"] ? String(values["room-file"]) : undefined,
  });
}

async function spectate(context: Context, outDir: string, values: Values): Promise<void> {
  const engineVersion = String(values["engine-version"] ?? "");
  const run = String(values.run ?? "");
  if (!engineVersion || !run) throw new Error("spectate needs --engine-version and --run");
  const chosen = await chooseBattle(context, values, engineVersion);
  context.event("chosen", { battle: summary(chosen) });
  if (values.prepare) await prepare(context, String(values.prepare), chosen);
  const lock = values.lock ? await takeLock(context, String(values.lock)) : undefined;
  try {
    const battle = context.session.battles.get(chosen.id);
    if (!battle?.running) throw new Error("the battle ended while we waited for the lock");
    await joinAndRun(context, outDir, run, battle, Number(values["launch-delay"]));
  } finally {
    context.session.leave();
    await lock?.release();
  }
}

async function joinAndRun(
  context: Context,
  outDir: string,
  run: string,
  battle: BattleView,
  launchDelaySeconds: number,
): Promise<void> {
  const scriptPassword = await context.session.joinAsSpectator(battle.id);
  context.scrubber.add(scriptPassword);
  context.event("joined", { battle: battle.id });
  const scriptPath = join(outDir, "script.txt");
  writeFileSync(scriptPath, startScript(battle, context.user, scriptPassword), { mode: 0o600 });
  await context.session.idle(1_000);
  context.session.askToWatch();
  context.event("asked-to-watch");
  await context.session.idle(launchDelaySeconds * 1000);
  try {
    await runEngine(context, run, scriptPath, battle);
  } finally {
    rmSync(scriptPath, { force: true });
  }
}

async function chooseBattle(context: Context, values: Values, engineVersion: string) {
  const filter = {
    engineVersions: [engineVersion],
    maps: values.maps ? readMaps(String(values.maps)) : undefined,
  };
  const maxWaitMs = Number(values["max-wait"]) * 1000;
  if (values.battle) {
    const battle = context.session.battles.get(Number(values.battle));
    if (!battle || !spectatable(battle, filter)) throw new Error("battle not spectatable");
    return battle;
  }
  if (values.running) return mostWatched(context, filter);
  if (values["watch-start"]) {
    return watchStart(context, filter, Number(values.delay) * 1000, maxWaitMs);
  }
  throw new Error("say which battle: --battle, --running or --watch-start");
}

// The running battle with the most spectators (the lobby does not say how many play).
function mostWatched(context: Context, filter: SpectateFilter): BattleView {
  const candidates = context.session.battles
    .list()
    .filter((battle) => spectatable(battle, filter))
    .sort((a, b) => b.spectatorCount - a.spectatorCount);
  if (candidates.length === 0) throw new Error("no running battle to spectate");
  return candidates[0];
}

// Waits for a battle to start, then for `delayMs` more, while it still runs.
async function watchStart(
  context: Context,
  filter: SpectateFilter,
  delayMs: number,
  maxWaitMs: number,
): Promise<BattleView> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const event = await context.session.nextEvent(deadline - Date.now());
    if (event?.kind !== "started") continue;
    const battle = event.battle;
    if (!spectatable(battle, filter)) continue;
    context.event("started", { battle: summary(battle) });
    if (delayMs === 0) return battle;
    await context.session.idle(delayMs);
    const now = context.session.battles.get(battle.id);
    if (now && spectatable(now, filter)) return now;
    context.event("ended-before-join", { battle: battle.id });
  }
  throw new Error("no battle started in time");
}

function readMaps(file: string): Set<string> {
  return new Set(
    readFileSync(file, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

main().catch((error: unknown) => {
  console.error(scrubber.scrub(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
