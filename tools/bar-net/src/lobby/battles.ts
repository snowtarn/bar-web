// The lobby's view of battles, kept up to date from the server's lines.

import {
  type Battle,
  type Line,
  parseBattleOpened,
  parseBattleUser,
  parseClientStatus,
  parseUpdateBattleInfo,
} from "./protocol.ts";

export interface BattleView extends Battle {
  spectatorCount: number;
  locked: boolean;
  running: boolean;
  users: string[];
  // When this client saw the battle start (ms since epoch), if it did.
  startedAt?: number;
}

export type BattleEvent = { kind: "started" | "ended"; battle: BattleView };

export class Battles {
  readonly #battles = new Map<number, BattleView>();
  readonly #inGame = new Set<string>();
  readonly #users = new Map<number, Set<string>>();

  // Applies one server line; returns a start or end of a battle it saw happen.
  apply(line: Line, now: number): BattleEvent | undefined {
    switch (line.command) {
      case "BATTLEOPENED":
        return this.#open(parseBattleOpened(line.args));
      case "BATTLECLOSED":
        this.#close(Number(line.args));
        return undefined;
      case "UPDATEBATTLEINFO":
        this.#update(parseUpdateBattleInfo(line.args));
        return undefined;
      case "JOINEDBATTLE":
        this.#join(parseBattleUser(line.args));
        return undefined;
      case "LEFTBATTLE":
        this.#leave(parseBattleUser(line.args));
        return undefined;
      case "CLIENTSTATUS":
        return this.#status(parseClientStatus(line.args), now);
      default:
        return undefined;
    }
  }

  // Forgets when running battles were first seen in game: at login that is the login's time,
  // not their start.
  forgetStarts(): void {
    for (const battle of this.#battles.values()) battle.startedAt = undefined;
  }

  // When a running battle started (ms since epoch), as an earlier login saw it: a page that was
  // reloaded keeps it. Only for a battle whose start this login has not seen.
  knowStart(id: number, startedAt: number): void {
    const battle = this.#battles.get(id);
    if (battle && battle.startedAt === undefined && this.#inGame.has(battle.founder))
      battle.startedAt = startedAt;
  }

  get(id: number): BattleView | undefined {
    const battle = this.#battles.get(id);
    return battle && this.#view(battle);
  }

  list(): BattleView[] {
    return [...this.#battles.values()].map((battle) => this.#view(battle));
  }

  #view(battle: BattleView): BattleView {
    return {
      ...battle,
      running: this.#inGame.has(battle.founder),
      users: [...(this.#users.get(battle.id) ?? [])],
    };
  }

  #open(battle: Battle): undefined {
    this.#battles.set(battle.id, {
      ...battle,
      spectatorCount: 0,
      locked: false,
      running: false,
      users: [],
    });
    this.#users.set(battle.id, new Set([battle.founder]));
  }

  #close(id: number): void {
    this.#battles.delete(id);
    this.#users.delete(id);
  }

  #update(info: ReturnType<typeof parseUpdateBattleInfo>): void {
    const battle = this.#battles.get(info.id);
    if (!battle) return;
    battle.spectatorCount = info.spectatorCount;
    battle.locked = info.locked;
    battle.mapName = info.mapName;
  }

  #join({ id, user }: { id: number; user: string }): void {
    this.#users.get(id)?.add(user);
  }

  #leave({ id, user }: { id: number; user: string }): void {
    this.#users.get(id)?.delete(user);
  }

  #status(status: ReturnType<typeof parseClientStatus>, now: number): BattleEvent | undefined {
    const was = this.#inGame.has(status.user);
    if (status.inGame) this.#inGame.add(status.user);
    else this.#inGame.delete(status.user);
    if (was === status.inGame) return undefined;
    const battle = [...this.#battles.values()].find((b) => b.founder === status.user);
    if (!battle) return undefined;
    battle.startedAt = status.inGame ? now : undefined;
    return { kind: status.inGame ? "started" : "ended", battle: this.#view(battle) };
  }
}

export interface SpectateFilter {
  engineVersions: string[]; // the engines we run (any of them will do)
  maps?: Set<string>; // the maps we have; none given: any
}

// Why a spectator may not join the battle (undefined: it may): running, open (not locked, no
// password), on one of our engines, on a map we have.
export function refusal(battle: BattleView, filter: SpectateFilter): string | undefined {
  if (!battle.running) return "not running";
  if (battle.locked) return "locked";
  if (battle.passworded) return "needs a password";
  const missingMap = filter.maps && !filter.maps.has(battle.mapName);
  return engineRefusal(battle, filter) ?? (missingMap ? "a map we do not have" : undefined);
}

// Why we may not join `battle` as a player, if we may not. A player joins a room before its
// game starts (BAR's autohost lets nobody into a running game as a player but through
// "!joinas <player>", a shared team, which we do not offer); a passworded room needs its password.
// Whether a slot is free is not known before the join: BAR's lobby tells nobody outside a room
// who is in it; a full room's autohost makes the joiner a spectator.
export function playerRefusal(battle: BattleView, filter: SpectateFilter): string | undefined {
  if (battle.running) return "running: spectate it";
  if (battle.locked) return "locked";
  return engineRefusal(battle, filter);
}

// Why we may not join `battle`'s room, if we may not: as a player, playerRefusal's. A spectator
// may join a room whose game runs too: the room shows its players and its chat, and the game is
// asked into only when the page says so (Controller "watch").
export function roomRefusal(
  battle: BattleView,
  filter: SpectateFilter,
  spectator: boolean,
): string | undefined {
  if (!spectator) return playerRefusal(battle, filter);
  if (battle.locked) return "locked";
  return engineRefusal(battle, filter);
}

// Why we may not go back into `battle`, a game we were in before the page was reloaded, if we
// may not: it runs, on one of our engines. Its password is ours to give, and the autohost decides.
export function rejoinRefusal(battle: BattleView, filter: SpectateFilter): string | undefined {
  if (!battle.running) return "not running";
  return engineRefusal(battle, filter);
}

// A battle on an engine we do not run, as a refusal.
function engineRefusal(battle: BattleView, filter: SpectateFilter): string | undefined {
  if (filter.engineVersions.includes(battle.engineVersion)) return undefined;
  return `engine ${battle.engineVersion}, ours ${filter.engineVersions.join(", ")}`;
}

export function spectatable(battle: BattleView, filter: SpectateFilter): boolean {
  return refusal(battle, filter) === undefined;
}
