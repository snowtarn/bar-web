// The render interface's reads of teams and players, named after the Lua API.
//
// Each function reads what the Lua function of its name reads, for a reader with full view (the
// render interface sees every team, as a spectator with full view does), and returns only the
// values the render interface uses, in plain types. Where it differs from its Lua function, its
// comment says how. Engine-free declarations; engine/recoil/spring/SpringTeams.cpp reads the engine.
#pragma once

#include <cstdint>
#include <string>

namespace Spring {

enum class Resource { Metal, Energy };

// Spring.GetTeamResources(teamID, "metal" | "energy"): its nine values, in its order.
struct TeamResources {
	float current;
	float storage;
	float pull;
	float income;
	float expense;
	float share;
	float sent;
	float received;
	float excess;
};
TeamResources GetTeamResources(int teamID, Resource resource);

// #Spring.GetTeamList(): teams are numbered 0 .. count - 1.
int GetTeamCount();

// Spring.GetGaiaTeamID(); -1 when the game has no Gaia team (Lua returns nothing then).
int GetGaiaTeamID();

// Spring.GetTeamInfo(teamID): leader (-1: none), isDead, isAI and allyTeam.
struct TeamInfo {
	int leader;
	bool isDead;
	bool isAI;
	int allyTeam;
};
TeamInfo GetTeamInfo(int teamID);

// Spring.GetTeamInfo(teamID): isDead, its third value (read every frame, without the rest).
bool GetTeamIsDead(int teamID);

// Spring.GetAIInfo(teamID): the name, its second value, of the team's first AI; "" for no AI.
std::string GetAIName(int teamID);

// Spring.GetTeamColor(teamID) as the engine keeps it: bytes, red, green, blue and alpha in that
// order from the lowest byte (Lua gives each divided by 255).
std::uint32_t GetTeamColor(int teamID);

// The team's running statistics: the period in progress, which Spring.GetTeamStatsHistory leaves
// out until it ends (every TEAM_STATS_PERIOD seconds). Its fields are named as Lua names them.
constexpr int TEAM_STATS_PERIOD = 15;
struct TeamStats {
	float metalUsed, energyUsed;
	float metalProduced, energyProduced;
	float metalExcess, energyExcess;
	float metalReceived, energyReceived;
	float metalSent, energySent;
	float damageDealt, damageReceived;
	int unitsProduced, unitsDied, unitsReceived, unitsSent, unitsCaptured, unitsOutCaptured, unitsKilled;
};
TeamStats GetTeamCurrentStats(int teamID);

// The team's unit count. Spring.GetTeamUnitCount(teamID) counts the unit handler's list of the
// team's units; this reads the team's own count (CTeam::GetNumUnits), which the render interface
// has always carried. Both change when a unit is added to or removed from the team.
unsigned int GetTeamUnitCount(int teamID);

// The number of player numbers, players and spectators: Spring.GetPlayerList() lists 0 .. count - 1.
int GetPlayerCount();

// Spring.GetPlayerInfo(playerID): name, active, spectator, teamID, pingTime, cpuUsage, country, rank
// and desynced. Ping is in milliseconds as the engine keeps it (Lua gives seconds).
struct PlayerInfo {
	std::string name;
	bool active;
	bool spectator;
	int teamID;
	int pingMilliseconds;
	float cpuUsage;
	std::string country;
	int rank;
	bool desynced;
	bool fromDemo; // no Lua counterpart: the player is one of the replay's, not its viewer
};
PlayerInfo GetPlayerInfo(int playerID);

// Spring.IsReplay().
bool IsReplay();

} // namespace Spring
