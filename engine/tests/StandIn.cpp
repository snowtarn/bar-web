#include "StandIn.h"

#include <algorithm>
#include <cstdarg>
#include <cstdio>

namespace StandIn {

World& Get()
{
	static World world;
	return world;
}

void Reset()
{
	Get() = World{};
}

namespace {

std::string Param(const std::map<std::string, std::string>& params, const char* key)
{
	const auto it = params.find(key);
	return it == params.end() ? std::string() : it->second;
}

} // namespace

const Unit& UnitOf(int unitID)
{
	return Get().units.at(unitID);
}

std::vector<Spring::Command> First(const std::vector<Spring::Command>& commands, int count)
{
	return {commands.begin(), commands.begin() + std::min<std::size_t>(commands.size(), static_cast<std::size_t>(count))};
}

} // namespace StandIn

namespace Spring {

using StandIn::Get;

TeamResources GetTeamResources(int teamID, Resource resource)
{
	const StandIn::Team& team = Get().teams.at(teamID);
	return resource == Resource::Metal ? team.metal : team.energy;
}

int GetTeamCount()
{
	return static_cast<int>(Get().teams.size());
}

int GetGaiaTeamID()
{
	return Get().gaiaTeam;
}

TeamInfo GetTeamInfo(int teamID)
{
	const StandIn::Team& team = Get().teams.at(teamID);
	return {team.leader, team.dead, !team.aiName.empty(), team.allyTeam};
}

bool GetTeamIsDead(int teamID)
{
	return Get().teams.at(teamID).dead;
}

std::string GetAIName(int teamID)
{
	return Get().teams.at(teamID).aiName;
}

std::uint32_t GetTeamColor(int teamID)
{
	return Get().teams.at(teamID).colour;
}

TeamStats GetTeamCurrentStats(int teamID)
{
	return Get().teams.at(teamID).stats;
}

unsigned int GetTeamUnitCount(int teamID)
{
	return Get().teams.at(teamID).units;
}

int GetPlayerCount()
{
	return static_cast<int>(Get().players.size());
}

PlayerInfo GetPlayerInfo(int playerID)
{
	return Get().players.at(playerID);
}

bool IsReplay()
{
	return Get().replay;
}

int GetUnitDefCount()
{
	return static_cast<int>(Get().unitDefs.size());
}

UnitDef GetUnitDef(int unitDefID)
{
	return Get().unitDefs.at(unitDefID).def;
}

std::optional<Model> GetUnitDefModel(int unitDefID)
{
	return Get().unitDefs.at(unitDefID).model;
}

std::string GetUnitDefCustomParam(int unitDefID, const char* key)
{
	return StandIn::Param(Get().unitDefs.at(unitDefID).customParams, key);
}

int GetFeatureDefCount()
{
	return static_cast<int>(Get().featureDefs.size());
}

FeatureDef GetFeatureDef(int featureDefID)
{
	return Get().featureDefs.at(featureDefID).def;
}

std::optional<Model> GetFeatureDefModel(int featureDefID)
{
	return Get().featureDefs.at(featureDefID).model;
}

std::string GetWeaponDefCustomParam(int weaponDefID, const char* key)
{
	return StandIn::Param(Get().weaponDefParams[weaponDefID], key);
}

std::vector<int> GetAllFeatures()
{
	std::vector<int> ids;
	for (const auto& [id, feature]: Get().features)
		ids.push_back(id);
	return ids;
}

std::optional<FeatureState> GetFeature(int featureID)
{
	const auto it = Get().features.find(featureID);
	if (it == Get().features.end())
		return std::nullopt;
	return it->second;
}

std::vector<IconType> ReadIconTypes()
{
	return Get().iconTypes;
}

void Echo(const char* format, ...)
{
	char line[2048];
	va_list args;
	va_start(args, format);
	std::vsnprintf(line, sizeof(line), format, args);
	va_end(args);
	Get().echoes.push_back(line);
}

GroundExtremes GetGroundExtremes()
{
	return Get().groundExtremes;
}

MapInfo GetMapInfo()
{
	return Get().mapInfo;
}

WaterRendering GetWaterRendering()
{
	return Get().water;
}

Float3 GetWind()
{
	return Get().wind;
}

std::vector<int> GetAllUnits()
{
	std::vector<int> ids;
	for (const auto& [id, unit]: Get().units)
		ids.push_back(id);
	return ids;
}

bool ValidUnitID(int unitID)
{
	return Get().units.count(unitID) != 0;
}

int GetUnitDefID(int unitID)
{
	return StandIn::UnitOf(unitID).defId;
}

int GetUnitTeam(int unitID)
{
	return StandIn::UnitOf(unitID).team;
}

UnitBars GetUnitBars(int unitID, int)
{
	return StandIn::UnitOf(unitID).bars;
}

UnitHealth GetUnitHealth(int unitID)
{
	return StandIn::UnitOf(unitID).health;
}

float GetUnitExperience(int unitID)
{
	return StandIn::UnitOf(unitID).experience;
}

UnitResources GetUnitResources(int unitID)
{
	return StandIn::UnitOf(unitID).resources;
}

std::optional<int> GetUnitIsBuilding(int unitID)
{
	return StandIn::UnitOf(unitID).building;
}

UnitIsStunned GetUnitIsStunned(int unitID)
{
	return StandIn::UnitOf(unitID).stunned;
}

bool GetUnitIsCloaked(int unitID)
{
	return StandIn::UnitOf(unitID).cloaked;
}

std::vector<Command> GetUnitCommands(int unitID, int count)
{
	return StandIn::First(StandIn::UnitOf(unitID).commands, count);
}

int GetUnitCommandCount(int unitID)
{
	return static_cast<int>(StandIn::UnitOf(unitID).commands.size());
}

std::vector<Command> GetFactoryCommands(int unitID, int count)
{
	const auto& queue = StandIn::UnitOf(unitID).factoryQueue;
	return queue ? StandIn::First(*queue, count) : std::vector<Command>{};
}

std::optional<int> GetFactoryCommandCount(int unitID)
{
	const auto& queue = StandIn::UnitOf(unitID).factoryQueue;
	return queue ? std::optional<int>(static_cast<int>(queue->size())) : std::nullopt;
}

BuilderTargets GetUnitBuilderTargets(int unitID)
{
	return StandIn::UnitOf(unitID).targets;
}

std::vector<int> GetUnitNanoPieces(int unitID)
{
	return StandIn::UnitOf(unitID).nanoPieces;
}

int GetMaxUnits()
{
	return Get().maxUnits;
}

int GetAllyTeamCount()
{
	return Get().allyTeams;
}

std::uint16_t GetUnitLosState(int unitID, int allyTeamID)
{
	const auto& states = StandIn::UnitOf(unitID).losState;
	const auto it = states.find(allyTeamID);
	return it == states.end() ? 0 : it->second;
}

bool GetUnitLeavesGhost(int unitID)
{
	return StandIn::UnitOf(unitID).leavesGhost;
}

Float3 GetUnitPositionError(int unitID, int)
{
	return StandIn::UnitOf(unitID).positionError;
}

bool GetGlobalLos(int)
{
	return Get().globalLos;
}

LosMaps GetLosMaps(int)
{
	Get().losCounts.resize(16);
	const LosMap map{Get().losCounts, 4, 4, 0};
	return {map, map, map, map, map, map};
}

LosMapSize GetLosMapSize()
{
	return {4, 4, 0};
}

void ForEachInParallel(int begin, int end, int step, const std::function<void(int)>& work)
{
	for (int i = begin; i < end; i += step)
		work(i);
}

int GetWorkerThreadCount()
{
	return 1;
}

int GetWorkerThreadNumber()
{
	return 0;
}

int GetWeaponDefCount()
{
	return static_cast<int>(Get().weaponDefs.size());
}

WeaponDef GetWeaponDef(int weaponDefID)
{
	return Get().weaponDefs.at(static_cast<std::size_t>(weaponDefID));
}

std::optional<ProjectileState> GetProjectile(int projectileID)
{
	const auto it = Get().projectiles.find(projectileID);
	if (it == Get().projectiles.end())
		return std::nullopt;
	return it->second;
}

Beam GetProjectileBeam(int projectileID)
{
	return Get().beams.at(projectileID);
}

std::size_t GetUnitPieceCount(int unitID)
{
	return StandIn::UnitOf(unitID).pieces.size();
}

void GetUnitPieceScripts(int unitID, std::span<PieceScript> pieces)
{
	const auto& own = StandIn::UnitOf(unitID).pieces;
	std::copy_n(own.begin(), std::min(pieces.size(), own.size()), pieces.begin());
}

std::size_t GetUnitPiecesUnsupported(int unitID)
{
	return StandIn::UnitOf(unitID).piecesUnsupported;
}

int GetGameFrame()
{
	return Get().frame;
}

GameSpeed GetGameSpeed()
{
	return Get().speed;
}

void SendCommands(const std::vector<std::string>& commands)
{
	Get().commands.insert(Get().commands.end(), commands.begin(), commands.end());
}

int GetConfigInt(const char* name)
{
	return Get().config.at(name);
}

bool LoadFile(const std::string& path, std::vector<std::uint8_t>& into)
{
	const auto file = Get().archiveFiles.find(path);
	if (file == Get().archiveFiles.end())
		return false;
	into = file->second;
	return true;
}

Float3 GetUnitPosition(int unitID)
{
	return StandIn::UnitOf(unitID).position;
}

bool GetUnitIsActive(int unitID)
{
	return StandIn::UnitOf(unitID).active;
}

std::vector<SoundSet> GetUnitDefSounds(int unitDefID)
{
	return Get().unitDefs.at(unitDefID).sounds;
}

WeaponDefSounds GetWeaponDefSounds(int weaponDefID)
{
	const auto it = Get().weaponSounds.find(weaponDefID);
	return it == Get().weaponSounds.end() ? WeaponDefSounds{} : it->second;
}

SoundItemDefs ReadSoundItemDefs()
{
	return Get().soundItems;
}

bool FileExists(const std::string& path)
{
	return Get().files.contains(path);
}

std::map<int, UnitSoundEffects> ReadUnitSoundEffects()
{
	return Get().unitSoundEffects;
}

bool CaptureSoundChannels(SoundListener&)
{
	return true;
}

int GetUnitAllyTeam(int unitID)
{
	return StandIn::UnitOf(unitID).allyTeam;
}

UnitVectors GetUnitVectors(int unitID)
{
	return StandIn::UnitOf(unitID).vectors;
}

UnitIsBeingBuilt GetUnitIsBeingBuilt(int unitID)
{
	return StandIn::UnitOf(unitID).built;
}

CornerHeights GetCornerHeights()
{
	return {Get().cornerHeights, 3, 3};
}

} // namespace Spring
