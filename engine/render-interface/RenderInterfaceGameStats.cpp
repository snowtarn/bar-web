#include "RenderInterfaceGameStats.h"
#include "RenderInterfaceGameLog.h"

#include "SpringDefs.h"
#include "SpringGame.h"
#include "SpringTeams.h"

namespace RenderInterface {

std::uint32_t StatisticsHistoryFrames()
{
	return static_cast<std::uint32_t>(Spring::TEAM_STATS_PERIOD * Spring::GAME_SPEED);
}

TeamStatisticsRecord StatisticsOf(int teamId)
{
	const Spring::TeamStats s = Spring::GetTeamCurrentStats(teamId);
	TeamStatisticsRecord r{};
	r.flags = TEAM_STATISTICS_PRESENT;
	r.metalUsed = s.metalUsed;
	r.energyUsed = s.energyUsed;
	r.metalProduced = s.metalProduced;
	r.energyProduced = s.energyProduced;
	r.metalExcess = s.metalExcess;
	r.energyExcess = s.energyExcess;
	r.metalReceived = s.metalReceived;
	r.energyReceived = s.energyReceived;
	r.metalSent = s.metalSent;
	r.energySent = s.energySent;
	r.damageDealt = s.damageDealt;
	r.damageReceived = s.damageReceived;
	r.unitsProduced = s.unitsProduced;
	r.unitsDied = s.unitsDied;
	r.unitsReceived = s.unitsReceived;
	r.unitsSent = s.unitsSent;
	r.unitsCaptured = s.unitsCaptured;
	r.unitsOutCaptured = s.unitsOutCaptured;
	r.unitsKilled = s.unitsKilled;
	return r;
}

std::uint32_t TechLevelOf(int unitDefId)
{
	return ParamNumber(Spring::GetUnitDefCustomParam(unitDefId, "techlevel"));
}

bool IsCommander(int unitDefId)
{
	return ParamFlag(Spring::GetUnitDefCustomParam(unitDefId, "iscommander"));
}

bool IsNuclear(int weaponDefId)
{
	return ParamFlag(Spring::GetWeaponDefCustomParam(weaponDefId, "nuclear"));
}

} // namespace RenderInterface
