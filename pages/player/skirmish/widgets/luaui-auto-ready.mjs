// Our LuaUI widget that starts a game whose start script lets players place their own start
// (startpostype 2, as BAR's scenarios have), for autoready=1 and the checks. Otherwise the player
// places the commander in the team's start box and presses Ready (features/start-placing.mjs).
// The game is started at once, as the engine's own force-start does (the `forcestart` command,
// Alt+F in a lobby game): the engine readies the player, and BAR's spawn gadget (game_initial_spawn.lua) puts the
// commander where it guesses best in the team's box (GuessStartSpot). A script with fixed start
// positions starts without it, and this widget does nothing there. It acts in the pre-game, for
// a player and not a spectator, and asks again until the game has started.

// The widget is web_auto_ready.lua beside this file.

export const AUTO_READY_FILE = "web_auto_ready.lua";

export const AUTO_READY_PATH = `LuaUI/Widgets/${AUTO_READY_FILE}`;

// Written out whole, so that the site's build copies the file (pages/site/site-bundle.ts).
export const AUTO_READY_URL = new URL("./web_auto_ready.lua", import.meta.url).href;
