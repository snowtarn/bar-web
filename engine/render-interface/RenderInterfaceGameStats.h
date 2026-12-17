// What the playback bar's graphs and markers need from the engine: each
// team's running statistics (CTeam's current TeamStatistics) and, from the
// definitions' customParams as the running game has them, a unit
// definition's tech level and commander flag and a weapon's nuclear flag.
// Read through the spring/ layer; engine-free.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>


namespace RenderInterface {

// The engine's own history interval of team statistics, in frames.
std::uint32_t StatisticsHistoryFrames();
TeamStatisticsRecord StatisticsOf(int teamId);

std::uint32_t TechLevelOf(int unitDefId);
bool IsCommander(int unitDefId);
bool IsNuclear(int weaponDefId);

} // namespace RenderInterface
