// The engine side of spring/SpringTeams.h: what each function reads, next to the Lua function's own
// reads in rts/Lua/LuaSyncedRead.cpp and LuaUnsyncedRead.cpp.

#include "SpringTeams.h"

#include "ExternalAI/SkirmishAIHandler.h"
#include "Game/GameSetup.h"
#include "Game/Players/Player.h"
#include "Game/Players/PlayerHandler.h"
#include "Sim/Misc/Team.h"
#include "Sim/Misc/TeamHandler.h"
#include "Sim/Misc/TeamStatistics.h"

static_assert(Spring::TEAM_STATS_PERIOD == TeamStatistics::statsPeriod);

namespace Spring {

TeamResources GetTeamResources(int teamID, Resource resource)
{
	const CTeam& team = *teamHandler.Team(teamID);
	const int r = resource == Resource::Metal ? 0 : 1;
	return {
		team.res[r],
		team.resStorage[r],
		team.resPrevPull[r],
		team.resPrevIncome[r],
		team.resPrevExpense[r],
		team.resShare[r],
		team.resPrevSent[r],
		team.resPrevReceived[r],
		team.resPrevExcess[r],
	};
}

int GetTeamCount()
{
	return teamHandler.ActiveTeams();
}

int GetGaiaTeamID()
{
	return teamHandler.GaiaTeamID();
}

TeamInfo GetTeamInfo(int teamID)
{
	const CTeam& team = *teamHandler.Team(teamID);
	return {team.GetLeader(), team.isDead, skirmishAIHandler.HasSkirmishAIsInTeam(teamID), teamHandler.AllyTeam(teamID)};
}

std::string GetAIName(int teamID)
{
	const std::vector<std::uint8_t> ais = skirmishAIHandler.GetSkirmishAIsInTeam(teamID);
	return ais.empty() ? std::string() : skirmishAIHandler.GetSkirmishAI(ais.front())->name;
}

std::uint32_t GetTeamColor(int teamID)
{
	const std::uint8_t* c = teamHandler.Team(teamID)->color;
	return c[0] | c[1] << 8 | c[2] << 16 | std::uint32_t(c[3]) << 24;
}

TeamStats GetTeamCurrentStats(int teamID)
{
	const TeamStatistics& s = teamHandler.Team(teamID)->GetCurrentStats();
	return {s.metalUsed, s.energyUsed, s.metalProduced, s.energyProduced, s.metalExcess, s.energyExcess,
		s.metalReceived, s.energyReceived, s.metalSent, s.energySent, s.damageDealt, s.damageReceived,
		s.unitsProduced, s.unitsDied, s.unitsReceived, s.unitsSent, s.unitsCaptured, s.unitsOutCaptured,
		s.unitsKilled};
}

bool GetTeamIsDead(int teamID)
{
	return teamHandler.Team(teamID)->isDead;
}

unsigned int GetTeamUnitCount(int teamID)
{
	return teamHandler.Team(teamID)->GetNumUnits();
}

int GetPlayerCount()
{
	return playerHandler.ActivePlayers();
}

PlayerInfo GetPlayerInfo(int playerID)
{
	const CPlayer& player = *playerHandler.Player(playerID);
	return {
		player.name,
		player.active,
		player.spectator,
		player.team,
		player.ping,
		player.cpuUsage,
		player.GetCountryCode(),
		player.GetRank(),
		player.IsDesynced(),
		player.IsFromDemo(),
	};
}

bool IsReplay()
{
	return gameSetup != nullptr && gameSetup->hostDemo;
}

} // namespace Spring
