// Keeps the battle we are in, and how, in localStorage so a reloaded page can go back into it.
// The start time is kept too, since a new login does not see it.
// The game server takes a name back only after the old link was silent for ReconnectTimeout,
// so the engine rejoins no earlier. (engine: CGameServer::BindConnection)

import { REJOIN_KEY } from "../../shared/online-use.mjs";

const KEEP_MS = 30 * 60_000;
export const RELEASE_MS = 16_000; // the server's ReconnectTimeout of 15 s, and a second more
const KINDS = new Set(["spectate", "player", "own", "room"]);

export function rejoinStore(storage = globalThis.localStorage, clock = Date.now) {
  const read = () => {
    try {
      const kept = JSON.parse(storage.getItem(REJOIN_KEY) ?? "null");
      return kept && Number.isInteger(kept.battle) && KINDS.has(kept.kind) ? kept : null;
    } catch {
      return null;
    }
  };
  const write = (record) => storage.setItem(REJOIN_KEY, JSON.stringify(record));
  return {
    save(record) {
      const kept = read();
      const same = kept?.battle === record.battle && kept?.user === record.user;
      const startedAt = record.startedAt ?? (same ? kept.startedAt : undefined);
      write({ ...record, ...(startedAt ? { startedAt } : {}), aliveAt: clock() });
    },
    // the server's old link went quiet about now
    left() {
      const kept = read();
      if (kept) write({ ...kept, leftAt: clock() });
    },
    forget: () => storage.removeItem(REJOIN_KEY),
    pending(user) {
      const kept = read();
      if (!kept || kept.user !== user) return null;
      return clock() - Math.max(kept.aliveAt ?? 0, kept.leftAt ?? 0) < KEEP_MS ? kept : null;
    },
  };
}

// null when the battle has ended or is gone.
export function rejoinPlan(record, battle) {
  if (!record || !battle) return null;
  if (battle.running) return "rejoin";
  return record.kind === "room" || record.kind === "own" ? "room" : null;
}

// ms until the game server takes our name back.
export function releaseWait(record, now = Date.now()) {
  const went = record.leftAt ?? record.aliveAt ?? 0;
  return Math.max(0, went + RELEASE_MS - now);
}

// `previous` is the kept record: a rejoin keeps how we were in the battle.
export function recordOf(state, previous, now = Date.now()) {
  const battle = state?.battle;
  if (!battle || state.phase === "idle" || state.phase === "failed") return null;
  const kind = kindOf(state, previous);
  if (!kind) return null;
  const startedAt = battle.gameSeconds === undefined ? undefined : now - battle.gameSeconds * 1000;
  return {
    battle: battle.id,
    kind,
    ...(state.owner || previous?.owner ? { owner: true } : {}),
    ...(startedAt ? { startedAt } : {}),
  };
}

function joinedKind(state) {
  if (state.phase === "room") return "room";
  return state.room?.player === false ? "spectate" : "player";
}

function kindOf(state, previous) {
  if (state.kind === "spectate") return "spectate";
  if (state.owner) return state.phase === "room" ? "room" : "own";
  if (state.kind === "join") return joinedKind(state);
  if (state.kind !== "rejoin") return null;
  return previous?.kind === "own" || previous?.kind === "spectate" ? previous.kind : "player";
}

// Only offered: a login never takes the user back by itself.
export function rejoinOffer(plan, battle) {
  if (plan === "rejoin")
    return {
      text: `You were in ${battle.title}, which is still running.`,
      action: "Back into the game",
    };
  if (plan === "room") return { text: `You were in ${battle.title}.`, action: "Back to the room" };
  return null;
}
