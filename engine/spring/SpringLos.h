// The render interface's reads of line of sight and radar, named after the Lua API where Lua has a
// counterpart: for a reader with full view, asking for one ally team. Engine-free declarations;
// engine/recoil/spring/SpringLos.cpp reads the engine.
#pragma once

#include "SpringValues.h"

#include <cstdint>
#include <span>

namespace Spring {

// The bits of Spring.GetUnitLosState(unitID, allyTeamID, true).
constexpr std::uint8_t LOS_INLOS = 1 << 0;     // in line of sight now
constexpr std::uint8_t LOS_INRADAR = 1 << 1;   // on radar now
constexpr std::uint8_t LOS_PREVLOS = 1 << 2;   // in line of sight before
constexpr std::uint8_t LOS_CONTRADAR = 1 << 3; // on radar ever since it was last in line of sight

// #Spring.GetAllyTeamList(): ally teams are numbered 0 .. count - 1.
int GetAllyTeamCount();

// Spring.GetUnitLosState(unitID, allyTeamID, true), raw, for a reader with full view.
std::uint16_t GetUnitLosState(int unitID, int allyTeamID);

// Spring.GetUnitLeavesGhost(unitID).
bool GetUnitLeavesGhost(int unitID);

// No Lua function gives it alone: the offset Spring.GetUnitPosition adds to a radar contact's
// position for a reader of ally team allyTeamID (CUnit::GetErrorVector).
Float3 GetUnitPositionError(int unitID, int allyTeamID);

// Spring.GetGlobalLos(allyTeamID).
bool GetGlobalLos(int allyTeamID);

// One of the engine's line-of-sight maps of an ally team: its counts row by row (rows along z) and
// its mip level (a square is Game.squareSize << mipLevel elmos). The counts stay the engine's: read
// them before the next simulation frame. No Lua counterpart: Lua asks a position at a time
// (Spring.GetPositionLosState).
struct LosMap {
	std::span<const std::uint16_t> counts;
	int width;
	int height;
	int mipLevel;
};

// The maps of an ally team. The jammer maps are the game's common ones (empty, with their mip
// level, when the game has a jammer map per ally team).
struct LosMaps {
	LosMap los;
	LosMap airLos;
	LosMap radar;
	LosMap sonar;
	LosMap jammer;
	LosMap sonarJammer;
};
LosMaps GetLosMaps(int allyTeamID);

// The line-of-sight map's size and mip level (the same for every ally team).
struct LosMapSize {
	int width;
	int height;
	int mipLevel;
};
LosMapSize GetLosMapSize();

} // namespace Spring
