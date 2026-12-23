// Would a newer BAR game still fit the player? Compares the files the player relies on between
// the pinned game (data/pinned-game.mjs) and BAR's newest, without running anything. Exit status 1
// when something breaks.
//
// Usage: node pages/drift/cli.mjs [game name]

import { readdir, readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { ADMITTED_PANELS, PANEL_SUPPORT } from "../player/barui/luaui-barui.mjs";
import { VERSIONS_PATH } from "../player/data/rapid.mjs";
import { WIDGET_FILES } from "../player/replay/luaui-whitelist.mjs";
import { FIXED_SETUP } from "../player/skirmish/setup.mjs";
import { compare } from "./compare.mjs";
import { download, newestName, openGame } from "./game.mjs";
import { code, supportedGl } from "./lua.mjs";

const PLAYER = new URL("../player/", import.meta.url);
const RECORDER = "barui/lua/record.lua";

// What barui/lua/ and the whitelist's handler reach into.
const HOOKS = {
  "luaui/main.lua": ["widgetHandler"],
  "luaui/barwidgets.lua": [
    "VFS.DirList",
    "whInfo",
    "basename",
    "widgets",
    "InsertWidgetRaw",
    "DrawScreenList",
    "orderList",
    "knownWidgets",
    "EnableWidget",
    "DisableWidget",
    "UpdateCallIn",
    "UpdateWidgetCallInRaw",
    "SaveConfigData",
    "__blankOutOrder",
    "Platform",
  ],
  "modules/i18n/i18n.lua": [],
  "luaui/widgets/gui_advplayerslist.lua": ["SetMaxPlayerNameWidth", "SetModulesPositionX"],
};

// The page's own Lua: its .lua files and the widgets written in its modules.
async function ourLua() {
  const names = await readdir(PLAYER, { recursive: true });
  const ours = names.filter((n) => /\.(lua|mjs)$/.test(n) && !n.endsWith(".test.mjs"));
  const texts = await Promise.all(ours.map((n) => readFile(new URL(n, PLAYER), "utf8")));
  return texts.map(code);
}

async function main(wanted) {
  const versions = gunzipSync(await download(VERSIONS_PATH.replace(/^.*\/byar\//, ""))).toString();
  const [pin, now] = await Promise.all(
    [FIXED_SETUP.game, wanted ?? newestName(versions)].map((name) =>
      openGame(download, versions, name),
    ),
  );
  const { breaks, notes } = await compare(pin, now, {
    widgets: WIDGET_FILES,
    panels: ADMITTED_PANELS.map((p) => p.file),
    support: PANEL_SUPPORT.map(([file]) => file),
    supported: supportedGl(await readFile(new URL(RECORDER, PLAYER), "utf8")),
    ours: await ourLua(),
    hooks: HOOKS,
  });
  console.log(`pinned: ${pin.name}\nchecked: ${now.name}`);
  for (const line of breaks) console.log(`BREAKS ${line}`);
  for (const line of notes) console.log(`note   ${line}`);
  console.log(breaks.length ? `${breaks.length} things break` : "nothing breaks");
  process.exitCode = breaks.length ? 1 : 0;
}

await main(process.argv[2]);
