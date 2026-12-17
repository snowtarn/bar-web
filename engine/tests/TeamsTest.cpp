#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceTeams.h"

#include <cstring>

using namespace RenderInterface;

namespace {

Spring::PlayerInfo Player(bool fromDemo)
{
	Spring::PlayerInfo player{};
	player.name = "Ann";
	player.active = true;
	player.teamID = 2;
	player.pingMilliseconds = 120;
	player.cpuUsage = 0.5f;
	player.country = "SE";
	player.rank = 3;
	player.fromDemo = fromDemo;
	return player;
}

} // namespace

TEST("a team's state carries its resources without sent and received")
{
	StandIn::Reset();
	StandIn::Team& team = StandIn::Get().teams[1];
	team.metal = {1, 2, 3, 4, 5, 6, 70, 80, 9};
	team.units = 12;
	const TeamStateRecord record = TeamStateOf(1);
	const float expected[RESOURCE_VALUES] = {1, 2, 3, 4, 5, 6, 9};
	CHECK(std::memcmp(record.metal, expected, sizeof(expected)) == 0);
	CHECK_EQ(record.unitCount, 12u);
	CHECK_EQ(record.flags, TEAM_STATE_PRESENT);
}

TEST("a dead team is flagged")
{
	StandIn::Reset();
	StandIn::Get().teams[0].dead = true;
	CHECK_EQ(TeamStateOf(0).flags, TEAM_STATE_PRESENT | TEAM_STATE_DEAD);
}

TEST("a replay's viewer has no ping or load")
{
	StandIn::Reset();
	StandIn::Get().replay = true;
	StandIn::Get().players[0] = Player(false);
	const PlayerRecord record = PlayerRecordOf(0);
	CHECK_EQ(record.ping, 0);
	CHECK_EQ(record.cpuUsage, 0.0f);
	CHECK_EQ(std::string(record.name), std::string("Ann"));
}

TEST("a replay's own players keep their ping and load")
{
	StandIn::Reset();
	StandIn::Get().replay = true;
	StandIn::Get().players[0] = Player(true);
	const PlayerRecord record = PlayerRecordOf(0);
	CHECK_EQ(record.ping, 120);
	CHECK_EQ(record.cpuUsage, 0.5f);
	CHECK(record.flags & PLAYER_FROM_DEMO);
}

TEST("a long name is cut and flagged")
{
	StandIn::Reset();
	Spring::PlayerInfo player = Player(false);
	player.name = std::string(40, 'x');
	StandIn::Get().players[0] = player;
	CHECK(PlayerRecordOf(0).flags & PLAYER_TRUNCATED);
}
