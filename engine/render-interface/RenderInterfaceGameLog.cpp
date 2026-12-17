#include "RenderInterfaceGameLog.h"
#include "RenderInterfaceBlock.h"

#include <algorithm>
#include <cstdlib>

namespace RenderInterface {

namespace {

constexpr std::uint8_t TIER_NONE = 1;
constexpr std::uint8_t TIER_TOP = 3; // tier 3 and above are marked as tier 3

std::uint8_t Byte(int value)
{
	return value < 0 || value > 0xfe ? NO_TEAM : static_cast<std::uint8_t>(value);
}

} // namespace

bool ParamFlag(const std::string& value)
{
	return value == "1" || value == "true";
}

std::uint32_t ParamNumber(const std::string& value)
{
	char* end = nullptr;
	const double number = std::strtod(value.c_str(), &end);
	if (end == value.c_str() || !(number >= 0.0) || number > 1e6)
		return 0;
	return static_cast<std::uint32_t>(number);
}

GameLog::GameLog(std::size_t allyTeams)
	: tierMarked(allyTeams, TIER_NONE)
{
}

void GameLog::Add(int frame, GameEvent kind, Side side, std::uint32_t def, std::uint32_t unitId)
{
	GameEventRecord record{};
	record.frame = frame;
	record.kind = static_cast<std::uint8_t>(kind);
	record.team = Byte(side.team);
	record.allyTeam = Byte(side.allyTeam);
	record.def = def;
	record.unitId = unitId;
	pending.push_back(record);
}

void GameLog::UnitFinished(int frame, Side side, std::uint32_t def, std::uint32_t techLevel, std::uint32_t unitId)
{
	if (side.allyTeam < 0 || static_cast<std::size_t>(side.allyTeam) >= tierMarked.size())
		return;
	std::uint8_t& marked = tierMarked[side.allyTeam];
	const std::uint8_t tier = static_cast<std::uint8_t>(std::min<std::uint32_t>(techLevel, TIER_TOP));
	// marks every tier skipped too: a first tier 3 unit is also the first above tier 1
	for (std::uint8_t t = marked + 1; t <= tier; ++t)
		Add(frame, t == 2 ? GameEvent::FirstTier2 : GameEvent::FirstTier3, side, def, unitId);
	marked = std::max(marked, tier);
}

void GameLog::CommanderDestroyed(int frame, Side side, std::uint32_t def, std::uint32_t unitId)
{
	Add(frame, GameEvent::CommanderDestroyed, side, def, unitId);
}

void GameLog::NuclearLaunch(int frame, Side side, std::uint32_t weaponDef)
{
	Add(frame, GameEvent::NuclearLaunch, side, weaponDef, NO_UNIT);
}

void GameLog::TeamDied(int frame, Side side, bool allyTeamOut)
{
	Add(frame, GameEvent::TeamDied, side, 0, NO_UNIT);
	if (allyTeamOut)
		Add(frame, GameEvent::AllyTeamEliminated, {-1, side.allyTeam}, 0, NO_UNIT);
}

std::uint32_t GameLog::Publish(Block& block)
{
	if (pending.empty())
		return 0;
	const std::uint32_t stored = block.AppendGameEvents(pending);
	pending.clear();
	return stored;
}

} // namespace RenderInterface
