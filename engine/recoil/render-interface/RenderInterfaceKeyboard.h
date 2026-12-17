// The page's keyboard as the engine's: a key message goes the way a real key
// goes (SpringApp's SDL_KEYDOWN and SDL_KEYUP), through the engine's input
// emulation for headless tests (debug.emulateKeyPress, rts/Lua/LuaDebugExtra.cpp):
// the key is held in KeyInput's emulated keys (with the modifier keys the
// message names, and the fake meta key), and the active controller gets the
// press, repeat or release. The engine's key bindings (BAR's, loaded by its
// cmd_bar_hotkeys) resolve it: LuaUI's KeyPress with the key's actions (BAR's
// panels), the GUI (command modes, Escape) and the action executors, in the
// engine's order. The page's scan code is used as it is: a headless engine has
// no keyboard layout to derive one. Actions that would stop the page's engine or
// take its keyboard (UNBOUND_ACTIONS) are unbound before each key. Unsynced.
#pragma once

#include "RenderInterfaceChannel.h"

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace RenderInterface {

// What a key press did: the actions the bindings gave it ("command extra"), and the time it took.
struct KeyReport {
	std::vector<std::string> actions;
	std::uint32_t micros;
};

// Gives the engine `key`; a report for a press (none for a repeat or a release, or without a
// controller to take it).
std::optional<KeyReport> ApplyKey(const KeyEvent& key);

} // namespace RenderInterface
