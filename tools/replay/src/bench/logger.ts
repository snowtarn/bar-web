// What a benchmark run has in place of BAR's LuaUI: only the logger widget, which writes every
// frame's checksum and simulation time (engine/widgets/sync_logger.lua), loaded as the replay page
// loads it (pages/player/replay/luaui-stub.mjs). BAR's widgets would take most of the run's time.
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { parseSdp, poolPath } from "../../../../pages/player/data/rapid.mjs";
import {
  ENTRY_STUB,
  HANDLER,
  HANDLER_PATH,
  stubOfSize,
} from "../../../../pages/player/replay/luaui-stub.mjs";
import { REPO } from "../common/workspace.ts";
import { rapidPackage } from "../record/precheck.ts";

const CONFIG = "LuaUI/Config";
const LUAUI_ENTRY = "luaui.lua";
export const STATS_INTERVAL = 100;

/** The logger's files in a run's write-dir, by name. */
export const logFile = (writeDir: string, name: string): string => join(writeDir, CONFIG, name);

/** The write-dir files that load the logger; it plays at `speed` with speed control off. */
export function loggerFiles(speed: number): Record<string, string> {
  const config = `return { speed = ${speed}, statsInterval = ${STATS_INTERVAL}, commands = { { frame = -1, cmd = "setmaxspeed ${speed}" } } }\n`;
  return {
    [HANDLER_PATH]: HANDLER,
    "LuaUI/Widgets/sync_logger.lua": readFileSync(
      join(REPO, "engine", "widgets", "sync_logger.lua"),
      "utf8",
    ),
    [`${CONFIG}/replay_config.lua`]: config,
  };
}

function linkAllBut(from: string, to: string, left: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from))
    if (name !== left) symlinkSync(join(from, name), join(to, name));
}

/** `content` as links in the new folder `out`, with `game`'s luaui.lua replaced by the entry that
 * loads the logger, padded to the size the game's file list says. */
export function contentWithLogger(content: string, out: string, game: string): void {
  const sdp = join(content, "packages", `${rapidPackage(content, game)}.sdp`);
  const entry = parseSdp(gunzipSync(readFileSync(sdp))).find(
    (f) => f.name.toLowerCase() === LUAUI_ENTRY,
  );
  const stub = entry && stubOfSize(entry.size, ENTRY_STUB);
  if (!entry || !stub) throw new Error(`${game} has no ${LUAUI_ENTRY} to replace`);
  const file = poolPath(entry.md5);
  const folder = dirname(file);
  linkAllBut(content, out, "pool");
  linkAllBut(join(content, "pool"), join(out, "pool"), basename(folder));
  linkAllBut(join(content, folder), join(out, folder), basename(file));
  writeFileSync(join(out, file), gzipSync(stub));
}
