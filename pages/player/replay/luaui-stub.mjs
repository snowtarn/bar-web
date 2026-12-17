// A viewer with LuaUI off (RenderInterfaceLuaUI=0) still has the engine load BAR's ~500 Lua
// widget files (13 MB, tens of seconds in a slow browser). The engine's file system gets a
// short `luaui.lua` instead; the simulation does not depend on LuaUI (docs/engine-port.md).
// The stub runs only the sync logger (engine/widgets/sync_logger.lua) through a small handler
// from the write directory, since the stub must stay the size of the file it replaces.
// It replaces the pool file in the mount list (not the stored copy), padded to the original
// size: the engine reads as many bytes as the package index says.

import { gzipText } from "../data/gzip.mjs";
import { poolPath } from "../data/rapid.mjs";

const LUAUI_ENTRY = "luaui.lua";

export const HANDLER_PATH = "LuaUI/viewer_main.lua";

export const entryStub = (handlerPath, note) =>
  `-- bar-web ${note}\nVFS.Include("${handlerPath}", nil, VFS.RAW)\n`;

export const ENTRY_STUB = entryStub(
  HANDLER_PATH,
  "viewer: the game's widgets are not loaded, only the replay logger.",
);

// The handler: runs the logger widget (if in the write directory) and what BAR's Autoquit
// widget does (quit 12 seconds after the game is over), handing them the call-ins.
export const HANDLER = `local WIDGET_FILE = "LuaUI/Widgets/sync_logger.lua"
local QUIT_DELAY = 12
local CALL_INS = { "Shutdown", "GameOver", "GameFrame", "UnitDamaged", "Update" }

local function loadLogger()
  local widget = {}
  local text = VFS.LoadFile(WIDGET_FILE, VFS.RAW)
  local chunk = text and assert(loadstring(text, WIDGET_FILE))
  if chunk then
    setfenv(chunk, setmetatable({ widget = widget }, { __index = _G }))
    chunk()
    return widget
  end
end

local function autoquit()
  local widget, gameOver = {}, nil
  function widget:GameOver()
    gameOver = Spring.GetTimer()
    Spring.Echo("<autoquit> Automatically exiting in " .. QUIT_DELAY .. " seconds.")
  end
  function widget:Update()
    if gameOver and Spring.DiffTimers(Spring.GetTimer(), gameOver) > QUIT_DELAY then
      Spring.Echo("<autoquit> Autoquit sending quit command.")
      Spring.SendCommands("quitforce")
      gameOver = nil
    end
  end
  return widget
end

local function forward(widgets, name)
  _G[name] = function(...)
    for _, widget in ipairs(widgets) do
      if widget[name] then widget[name](widget, ...) end
    end
  end
  Script.UpdateCallIn(name)
end

local logger = Spring.GetConfigInt("RenderInterfaceLuaUI", 1) ~= 0 and loadLogger()
if logger then
  local widgets = { logger, autoquit() }
  for _, name in ipairs(CALL_INS) do forward(widgets, name) end
  logger:Initialize()
end
`;

export const luaUIIsOff = (settings) => settings.RenderInterfaceLuaUI === "0";

// The stub as `size` bytes of text, or null when the file it replaces is too small.
export function stubOfSize(size, stub = ENTRY_STUB) {
  return size < stub.length ? null : stub + " ".repeat(size - stub.length);
}

// `blobs` with the pool file of the game's luaui.lua replaced by the stub; unchanged when the
// game has none.
export async function withLuaUIStub(blobs, sdpFiles, entryFile = ENTRY_STUB) {
  const entry = sdpFiles.find((f) => f.name.toLowerCase() === LUAUI_ENTRY);
  const stub = entry && stubOfSize(entry.size, entryFile);
  const path = entry && poolPath(entry.md5);
  if (stub === null || !blobs.some((b) => b.name === path)) return blobs;
  const data = new Blob([await gzipText(stub)]);
  return blobs.map((b) => (b.name === path ? { ...b, data } : b));
}
