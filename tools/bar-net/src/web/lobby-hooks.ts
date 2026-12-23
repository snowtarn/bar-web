// The controller's lobby hooks (controller.ts GameHooks, JoinHooks) on a logged-in session: a
// join as a player (../lobby/join-player.ts), a room of ours (../lobby/private-room.ts: opened,
// claimed, started and stopped) and its owner's changes (../lobby/room-admin.ts). A page
// (page-lobby.ts) uses them.

import { askToStart, joinAsPlayer, roomView, setReady } from "../lobby/join-player.ts";
import type { Context } from "../lobby/lobby-context.ts";
import {
  askForRoom,
  claimRoom,
  type RoomOptions,
  startGame,
  stopIfRunning,
  strangers,
  waitForRoom,
} from "../lobby/private-room.ts";
import { findPublicRoom } from "../lobby/public-room.ts";
import { linesFor } from "../lobby/room-admin.ts";
import type { GameHooks, JoinHooks } from "./controller.ts";

export function gameHooks(context: Context): GameHooks {
  return {
    start: (battle) => startGame(context, battle),
    strangers: (battle) => strangers(context, battle).length,
    stop: (battle, afterMs) => stopIfRunning(context, battle, afterMs),
  };
}

// `ais`: the AIs the site's engine runs, the only ones an owner may add.
export function joinHooks(
  context: Context,
  options: Omit<RoomOptions, "ai">,
  ais: readonly string[],
): JoinHooks {
  return {
    join: (battle, password, options) => joinAsPlayer(context, battle, password, options),
    room: (battle) => roomView(context, battle),
    setReady: (ready) => setReady(context, ready),
    start: () => askToStart(context),
    openRoom: async ({ public: open }) => {
      if (open) return { battle: findPublicRoom(context, options.manager, options.engineVersion) };
      const room = await askForRoom(context, options.manager, options.keeper);
      const battle = await waitForRoom(context, room.instance, options.engineVersion);
      return { battle, ...(room.password ? { password: room.password } : {}) };
    },
    claim: ({ public: open }) => claimRoom(context, { preset: open ? "custom" : undefined }),
    admin: (request) => {
      const room = context.session.room();
      const battle = room && context.session.battles.get(room.battle);
      if (!room || !battle) throw new Error("not in a room");
      for (const line of linesFor(request, room.members(battle.users), ais, room.sides())) {
        if (line.quiet) room.quietly(line.args);
        context.session.sendRoomLine(line);
      }
      context.event("room-change", { kind: request.kind });
    },
  };
}
