#include "RenderInterfaceTeams.h"
#include "RenderInterfaceBlock.h"

#include "SpringTeams.h"

namespace RenderInterface {

namespace {

// The values of Spring.GetTeamResources in its order, without sent and received.
void FillResources(const Spring::TeamResources& r, float (&out)[RESOURCE_VALUES])
{
	out[0] = r.current;
	out[1] = r.storage;
	out[2] = r.pull;
	out[3] = r.income;
	out[4] = r.expense;
	out[5] = r.share;
	out[6] = r.excess;
}

// Whether the player's load and ping are the game's: in a replay, those of its
// viewer are this machine's, measured in wall-clock time, and differ from run to run.
bool Recorded(const Spring::PlayerInfo& player)
{
	return player.fromDemo || !Spring::IsReplay();
}

} // namespace

TeamStateRecord TeamStateOf(int teamId)
{
	TeamStateRecord record{};
	record.flags = TEAM_STATE_PRESENT | (Spring::GetTeamIsDead(teamId) ? TEAM_STATE_DEAD : 0);
	record.unitCount = Spring::GetTeamUnitCount(teamId);
	FillResources(Spring::GetTeamResources(teamId, Spring::Resource::Metal), record.metal);
	FillResources(Spring::GetTeamResources(teamId, Spring::Resource::Energy), record.energy);
	return record;
}

std::uint32_t PlayerCount()
{
	return static_cast<std::uint32_t>(Spring::GetPlayerCount());
}

PlayerRecord PlayerRecordOf(int playerId)
{
	const Spring::PlayerInfo player = Spring::GetPlayerInfo(playerId);
	PlayerRecord record{};
	record.id = static_cast<std::uint32_t>(playerId);
	record.team = player.teamID;
	record.flags = PLAYER_PRESENT | (player.spectator ? PLAYER_SPECTATOR : 0) | (player.active ? PLAYER_ACTIVE : 0) |
		(player.fromDemo ? PLAYER_FROM_DEMO : 0) | (player.desynced ? PLAYER_DESYNCED : 0);
	if (Recorded(player)) {
		record.cpuUsage = player.cpuUsage;
		record.ping = player.pingMilliseconds;
	}
	record.rank = player.rank;
	CopyString(record.country, player.country);
	if (!CopyString(record.name, player.name))
		record.flags |= PLAYER_TRUNCATED;
	return record;
}

} // namespace RenderInterface
