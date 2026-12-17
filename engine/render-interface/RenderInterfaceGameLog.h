// The game's events that the playback bar marks (a commander destroyed,
// an ally team's first tier 2 and tier 3 unit, a nuclear launch, a team out,
// an ally team eliminated), gathered from the engine's events as they come and
// appended to the block's log with the frame. Engine-free (the exporter reads
// the engine and calls in), so it is unit-tested natively.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <span>
#include <string>
#include <vector>

namespace RenderInterface {

class Block;

// A definition's customParams value as a flag ("1", or "true") and as a whole
// number (0 when absent or not a number).
bool ParamFlag(const std::string& value);
std::uint32_t ParamNumber(const std::string& value);

// Who did it: a team and its ally team.
struct Side {
	int team;
	int allyTeam;
};

class GameLog {
public:
	explicit GameLog(std::size_t allyTeams);

	// A unit finished being built: an ally team's first of tech level 2, and of 3 or more, are marked.
	void UnitFinished(int frame, Side side, std::uint32_t def, std::uint32_t techLevel, std::uint32_t unitId);
	void CommanderDestroyed(int frame, Side side, std::uint32_t def, std::uint32_t unitId);
	void NuclearLaunch(int frame, Side side, std::uint32_t weaponDef);
	// A team is out; allyTeamOut: it was the last of its ally team.
	void TeamDied(int frame, Side side, bool allyTeamOut);

	std::span<const GameEventRecord> Pending() const { return pending; }
	// Appends what is pending to the block's log; returns how many were stored.
	std::uint32_t Publish(Block& block);

private:
	void Add(int frame, GameEvent kind, Side side, std::uint32_t def, std::uint32_t unitId);

	std::vector<std::uint8_t> tierMarked; // per ally team: the highest tier marked so far (1: none)
	std::vector<GameEventRecord> pending;
};

} // namespace RenderInterface
