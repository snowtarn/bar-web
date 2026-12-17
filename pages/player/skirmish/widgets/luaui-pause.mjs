// Our LuaUI widget that keeps who paused the game: the engine tells LuaUI's GamePaused call-in
// (a player's pause or unpause, as BAR's pause screen hears it), and the widget keeps the last in
// WG.barwebPause ({paused, by}: by is the player's name), where the UI bridge reads it for the
// page (player/barui/lua/bridge.lua, its "Z" line): a spectated game says who paused it. It also
// keeps the game server's frame as LuaUI's GameProgress call-in hears it (the server sends it to
// a joining client and then every 5 s of game time: Recoil's NETMSG_GAME_FRAME_PROGRESS), in
// WG.barwebServerFrame, which the bridge gives the page as its "G" line: how far behind live a
// spectator is, measured. And it keeps that the game is over (LuaUI's GameOver, when the engine
// has simulated the game's end), in WG.barwebGameOver, the bridge's "O" line: a spectated battle
// has ended for the page only when its engine has played it to the end.

// The widget is web_pause.lua beside this file.

export const PAUSE_FILE = "web_pause.lua";

export const PAUSE_PATH = `LuaUI/Widgets/${PAUSE_FILE}`;

// Written out whole, so that the site's build copies the file (pages/site/site-bundle.ts).
export const PAUSE_URL = new URL("./web_pause.lua", import.meta.url).href;
