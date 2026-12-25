import assert from "node:assert/strict";
import { test } from "node:test";
import { luaUIMode, luaUIReplacement } from "./luaui-mode.mjs";

const on = {};
const off = { RenderInterfaceLuaUI: "0" };

test("a mode name is taken as given, anything else is the fallback", () => {
  assert.equal(luaUIMode("full", "stub"), "full");
  assert.equal(luaUIMode("whitelist", "stub"), "whitelist");
  assert.equal(luaUIMode("other", "whitelist"), "whitelist");
  assert.equal(luaUIMode(null, "stub"), "stub");
});

test("the whitelist mode has its own handler", () => {
  const { handler } = luaUIReplacement("whitelist", on);
  assert.equal(handler.path, "LuaUI/skirmish_main.lua");
  assert.match(handler.text, /WHITELIST/);
});

test("the whitelist mode loads our widgets and lists them", () => {
  const { handler, files } = luaUIReplacement("whitelist", on);
  assert.deepEqual(
    files.map((f) => f.path),
    [
      "LuaUI/Widgets/web_data_source.lua",
      "LuaUI/Widgets/web_pause.lua",
      "LuaUI/Widgets/web_auto_ready.lua",
    ],
  );
  assert.match(handler.text, /\["web_data_source\.lua"\] = true/);
  assert.match(handler.text, /\["web_pause\.lua"\] = true/);
  assert.match(handler.text, /\["web_auto_ready\.lua"\] = true/);
});

test("the stub mode has no widgets of ours", () => {
  assert.deepEqual(luaUIReplacement("stub", on).files, []);
});

test("the stub mode has the replay logger's handler", () => {
  const { handler } = luaUIReplacement("stub", on);
  assert.equal(handler.path, "LuaUI/viewer_main.lua");
});

test("the full mode replaces nothing", () => {
  assert.equal(luaUIReplacement("full", on), null);
});

test("settings that turn LuaUI off give the stub in every mode", () => {
  for (const mode of ["stub", "whitelist", "barui", "full"])
    assert.equal(luaUIReplacement(mode, off).handler.path, "LuaUI/viewer_main.lua");
});

test("the barui mode has the whitelist's handler with the admitted panels and their support", () => {
  const { handler } = luaUIReplacement("barui", on);
  assert.equal(handler.path, "LuaUI/skirmish_main.lua");
  for (const file of ["gui_gridmenu.lua", "gui_flowui.lua", "web_data_source.lua"])
    assert.ok(handler.text.includes(`["${file}"] = true`), file);
  assert.match(
    handler.text,
    /barWebUI\.Install\(\)[\s\S]*LoadFile\(STARTUP[\s\S]*barWebUI\.Attach\(\)/,
  );
});

test("the barui mode has the data source, the bridge's files, the admission list and the options", () => {
  const { files } = luaUIReplacement("barui", on);
  assert.deepEqual(
    files.map((f) => f.path),
    [
      "LuaUI/Widgets/web_data_source.lua",
      "LuaUI/Widgets/web_pause.lua",
      "LuaUI/Widgets/web_auto_ready.lua",
      "LuaUI/barweb/bridge.lua",
      "LuaUI/barweb/record.lua",
      "LuaUI/barweb/fonts.lua",
      "LuaUI/barweb/input.lua",
      "LuaUI/barweb/panels.lua",
      "LuaUI/barweb/switches.lua",
      "LuaUI/barweb/budget.lua",
      "LuaUI/barweb/profile.lua",
      "LuaUI/barweb/rows.lua",
      "LuaUI/barweb/music.lua",
      "LuaUI/barweb/standins.lua",
      "LuaUI/barweb/rest.lua",
      "LuaUI/barweb/commands.lua",
      "LuaUI/barweb/fixes.lua",
      "LuaUI/barweb/admitted.lua",
      "LuaUI/barweb/options.lua",
    ],
  );
});

test("the barui mode's options reach the bridge", () => {
  const options = (uiOptions) =>
    luaUIReplacement("barui", on, uiOptions).files.find((f) => f.path.endsWith("options.lua"));
  assert.match(options({ profile: true }).text, /^return \{ profile = true, /);
  assert.match(options().text, /^return \{ profile = false, /);
  assert.match(options().text, /passes = \{ \["api_unit_tracker_gl4.lua"\] = "gl4" \}/);
});

test("a page where the player places the start has the data source but not the auto-ready widget", () => {
  for (const mode of ["whitelist", "barui"]) {
    const paths = luaUIReplacement(mode, on, { autoReady: false }).files.map((f) => f.path);
    assert.ok(paths.includes("LuaUI/Widgets/web_data_source.lua"), mode);
    assert.ok(!paths.includes("LuaUI/Widgets/web_auto_ready.lua"), mode);
  }
});

test("a player of a game on another server has the net player widget instead of auto-ready", () => {
  const paths = luaUIReplacement("whitelist", on, { netPlayer: true }).files.map((f) => f.path);
  assert.ok(paths.includes("LuaUI/Widgets/web_net_player.lua"));
  assert.ok(!paths.includes("LuaUI/Widgets/web_auto_ready.lua"));
});

test("a net player's run keeps the replay logger, which ends it at frames=", () => {
  const { handler } = luaUIReplacement("whitelist", on, { netPlayer: true });
  assert.match(handler.text, /\["sync_logger\.lua"\] = true/);
  const skirmish = luaUIReplacement("whitelist", on, { autoReady: false });
  assert.doesNotMatch(skirmish.handler.text, /sync_logger/);
});

test("a player of a game on another server with BAR's panels places the start itself", () => {
  const { files } = luaUIReplacement("barui", on, {
    netPlayer: true,
    autoReady: false,
    probes: false,
  });
  const widget = files.find((f) => f.path === "LuaUI/Widgets/web_net_player.lua");
  assert.match(widget.text, /local AUTO_READY = false/);
  assert.match(widget.text, /local PROBES = 0/);
});

test("the barui mode with settings files admits the page's switches in BAR's window", () => {
  const { handler } = luaUIReplacement("barui", on, { settingFiles: [] });
  for (const file of ["web_overlay.lua", "web_reset.lua", "web_attackrange.lua"])
    assert.ok(handler.text.includes(`["${file}"] = true`), file);
});

test("the replay logger runs beside BAR's panels only when asked for", () => {
  const handlerOf = (options) => luaUIReplacement("barui", on, options).handler.text;
  assert.match(handlerOf({ logger: true }), /sync_logger\.lua/);
  assert.doesNotMatch(handlerOf({}), /sync_logger\.lua/);
});
