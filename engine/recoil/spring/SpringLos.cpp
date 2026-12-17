// The engine side of spring/SpringLos.h, next to the Lua functions in rts/Lua/LuaSyncedRead.cpp.

#include "SpringLos.h"

#include "Sim/Misc/LosHandler.h"
#include "Sim/Misc/ModInfo.h"
#include "Sim/Misc/TeamHandler.h"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitHandler.h"

static_assert(Spring::LOS_INLOS == LOS_INLOS && Spring::LOS_INRADAR == LOS_INRADAR &&
	Spring::LOS_PREVLOS == LOS_PREVLOS && Spring::LOS_CONTRADAR == LOS_CONTRADAR);

namespace Spring {

namespace {

const CUnit& UnitOf(int unitID)
{
	return *unitHandler.GetUnit(unitID);
}

LosMap MapOf(const ILosType& type, int allyTeam)
{
	const auto& counts = type.losMaps[allyTeam].GetLosMap();
	return {{counts.data(), counts.size()}, type.size.x, type.size.y, type.mipLevel};
}

LosMap JammerOf(const ILosType& type)
{
	return modInfo.separateJammers ? LosMap{{}, 0, 0, type.mipLevel} : MapOf(type, 0);
}

} // namespace

int GetAllyTeamCount()
{
	return teamHandler.ActiveAllyTeams();
}

std::uint16_t GetUnitLosState(int unitID, int allyTeamID)
{
	return UnitOf(unitID).losStatus[allyTeamID];
}

bool GetUnitLeavesGhost(int unitID)
{
	return UnitOf(unitID).leavesGhost;
}

Float3 GetUnitPositionError(int unitID, int allyTeamID)
{
	const float3 error = UnitOf(unitID).GetErrorVector(allyTeamID);
	return {error.x, error.y, error.z};
}

bool GetGlobalLos(int allyTeamID)
{
	return losHandler->GetGlobalLOS(allyTeamID);
}

LosMaps GetLosMaps(int allyTeamID)
{
	const CLosHandler& h = *losHandler;
	return {MapOf(h.los, allyTeamID), MapOf(h.airLos, allyTeamID), MapOf(h.radar, allyTeamID),
		MapOf(h.sonar, allyTeamID), JammerOf(h.jammer), JammerOf(h.sonarJammer)};
}

LosMapSize GetLosMapSize()
{
	return {losHandler->los.size.x, losHandler->los.size.y, losHandler->los.mipLevel};
}

} // namespace Spring
