// The engine constants and game files the render interface reads, named after the Lua API (Lua's
// Game table, Spring.*). Engine-free declarations; engine/recoil/spring/SpringGame.cpp reads the
// engine and checks each constant against the engine's own at compile time.
#pragma once

#include <string>
#include <vector>

namespace Spring {

constexpr int SQUARE_SIZE = 8; // Game.squareSize: elmos per map square
constexpr int GAME_SPEED = 30; // Game.gameSpeed: simulation frames per second
constexpr int MAX_FEATURES = 32000; // no Lua counterpart: the engine's most features at once (MAX_FEATURES)

// One entry of the game's gamedata/icontypes.lua, read as the engine's CIconHandler reads it.
struct IconType {
	std::string name;
	std::string bitmap;
	float size;
	float distance;
	bool radiusAdjust;
	float drawOrder;
	float texCoords[4]; // u0, v0, u1, v1
};

// No Lua counterpart: the game's gamedata/icontypes.lua (Lua reads it with VFS.Include) run by the
// engine's Lua parser without file access for the script itself. BAR's file reads every unit file
// only to work out each type's drawOrder (5 s of the first frame in the wasm build); without file
// access drawOrder is what the file sets. Empty when the file fails, after a warning in the log.
std::vector<IconType> ReadIconTypes();

// Spring.GetGameFrame(): the simulation frame.
int GetGameFrame();

// Spring.Echo: a line in the engine's log (infolog), printf-style.
void Echo(const char* format, ...) __attribute__((format(printf, 1, 2)));

} // namespace Spring
