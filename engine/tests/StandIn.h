// A stand-in for the engine behind spring/: the Spring:: functions read this world, which a test
// sets up (StandIn::Reset() first). Only for the engine-free tests.
#pragma once

#include "SpringDefs.h"
#include "SpringFeatures.h"
#include "SpringGame.h"
#include "SpringLos.h"
#include "SpringThreads.h"
#include "SpringMap.h"
#include "SpringPieces.h"
#include "SpringProjectiles.h"
#include "SpringSounds.h"
#include "SpringTeams.h"
#include "SpringUnits.h"

#include <map>
#include <set>
#include <optional>
#include <string>
#include <vector>

namespace StandIn {

struct Team {
	Spring::TeamResources metal{};
	Spring::TeamResources energy{};
	bool dead = false;
	unsigned int units = 0;
	int leader = -1;
	int allyTeam = 0;
	std::string aiName; // "" for no AI
	std::uint32_t colour = 0;
	Spring::TeamStats stats{};
};

struct UnitDef {
	Spring::UnitDef def{};
	std::optional<Spring::Model> model;
	std::map<std::string, std::string> customParams;
	std::vector<Spring::SoundSet> sounds;
};

struct FeatureDef {
	Spring::FeatureDef def{};
	std::optional<Spring::Model> model;
};

struct Unit {
	int defId = 1;
	int team = 0;
	Spring::UnitHealth health{};
	Spring::UnitBars bars{};
	float experience = 0.0f;
	Spring::UnitResources resources{};
	std::optional<int> building;
	Spring::UnitIsStunned stunned{};
	bool cloaked = false;
	std::vector<Spring::Command> commands; // its own queue, or a factory's rally orders
	std::optional<std::vector<Spring::Command>> factoryQueue; // a factory's build queue
	Spring::BuilderTargets targets{};
	std::vector<int> nanoPieces;
	std::map<int, std::uint16_t> losState; // by ally team
	bool leavesGhost = false;
	Spring::Float3 positionError{};
	std::vector<Spring::PieceScript> pieces;
	std::size_t piecesUnsupported = 0;
	Spring::Float3 position{};
	bool active = false;
	int allyTeam = 0;
	Spring::UnitVectors vectors{{0, 0, 1}, {0, 1, 0}, {1, 0, 0}};
	Spring::UnitIsBeingBuilt built{};
};

struct World {
	std::map<int, Team> teams;
	int gaiaTeam = -1;
	std::map<int, Spring::PlayerInfo> players;
	bool replay = false;
	std::map<int, UnitDef> unitDefs; // ids 1 .. count
	std::map<int, FeatureDef> featureDefs; // ids 0 .. count - 1
	std::map<int, std::map<std::string, std::string>> weaponDefParams;
	std::vector<Spring::WeaponDef> weaponDefs; // ids 0 .. count - 1
	std::map<int, Spring::ProjectileState> projectiles;
	std::map<int, Spring::Beam> beams;
	std::map<int, Spring::WeaponDefSounds> weaponSounds;
	Spring::SoundItemDefs soundItems;
	std::set<std::string> files;
	std::map<std::string, std::vector<std::uint8_t>> archiveFiles; // what VFS.LoadFile finds
	std::map<int, Spring::UnitSoundEffects> unitSoundEffects;
	int frame = 0;
	Spring::GameSpeed speed{1.0f, 1.0f, false, 20.0f};
	std::map<std::string, int> config; // the engine's settings
	std::vector<std::string> commands; // Spring.SendCommands' commands
	std::vector<float> cornerHeights = std::vector<float>(9, 0.0f); // 3 by 3
	std::map<int, Spring::FeatureState> features; // in Spring.GetAllFeatures' order
	std::vector<Spring::IconType> iconTypes;
	Spring::GroundExtremes groundExtremes{};
	Spring::MapInfo mapInfo{};
	Spring::WaterRendering water{};
	Spring::Float3 wind{};
	std::vector<std::string> echoes; // Spring.Echo's lines
	std::map<int, Unit> units;
	int maxUnits = 64;
	int allyTeams = 2;
	std::vector<std::uint16_t> losCounts; // every map of every ally team, 4 by 4
	bool globalLos = false;
};

World& Get();
void Reset();

} // namespace StandIn
