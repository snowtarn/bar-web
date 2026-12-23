#!/usr/bin/env bats

load helpers

# The UI bridge's Lua (pages/player/barui/lua/), run with Lua 5.1 (LuaUI's language) against
# fakes of the engine's globals: the recorder and its guard, the fonts, the page's input, the
# admitted panels, their budgets, and the bridge.
setup() {
  command -v lua5.1 >/dev/null || skip "no lua5.1"
  cd "$SCRIPTS/.." || return
}

run_lua_tests() {
  run lua5.1 "tests/unit/barui-lua/$1" pages/player/barui/lua/
  echo "$output"
  [ "$status" -eq 0 ]
}

@test "the recorder records 2D gl calls as a draw list and refuses the rest to panels" {
  run_lua_tests record_test.lua
}

@test "the fonts measure with the font file's metrics and record their printing" {
  run_lua_tests fonts_test.lua
}

@test "the page's input reaches BAR's call-ins" {
  run_lua_tests input_test.lua
}

@test "only admitted panels are guarded and drawn" {
  run_lua_tests panels_test.lua
}

@test "each panel's draws are counted against its budget" {
  run_lua_tests budget_test.lua
}

@test "the bridge draws the admitted panels and publishes changed lists with their statistics" {
  run_lua_tests bridge_test.lua
}

@test "LuaUI rests while the simulation stands still and nothing stirs it" {
  run_lua_tests rest_test.lua
}

@test "the profiler times widgets' call-ins and reports the largest totals" {
  run_lua_tests profile_test.lua
}

@test "the settings window's rows that do nothing are hidden" {
  run_lua_tests rows_test.lua
}

@test "the music widget's stream calls are kept as one stream, and the page answers its time" {
  run_lua_tests music_test.lua
}

@test "a widget that is not admitted is stood in for with BAR's answers without it" {
  run_lua_tests standins_test.lua
}

@test "commands the headless engine would answer in the chat stay in the page's Lua" {
  run_lua_tests commands_test.lua
}

@test "BAR's players list makes room for the names it draws" {
  run_lua_tests fixes_test.lua
}
