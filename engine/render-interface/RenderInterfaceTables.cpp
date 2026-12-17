#include "RenderInterfaceTables.h"
#include "RenderInterfaceBlock.h"
#include "RenderInterfaceGameStats.h"

#include "SpringDefs.h"
#include "SpringGame.h"
#include "SpringMap.h"
#include "SpringTeams.h"

#include <algorithm>

namespace RenderInterface {

namespace {

void CopyColour(float* to, const Spring::Float3& from)
{
	to[0] = from.x;
	to[1] = from.y;
	to[2] = from.z;
}

// The AI's name if an AI plays the team, else its leading player's.
std::string TeamName(int teamId, const Spring::TeamInfo& team)
{
	if (teamId == Spring::GetGaiaTeamID())
		return "Gaia";
	if (team.isAI)
		return Spring::GetAIName(teamId);
	if (team.leader >= 0 && team.leader < Spring::GetPlayerCount())
		return Spring::GetPlayerInfo(team.leader).name;
	return "";
}

std::uint32_t TeamFlags(int teamId, const Spring::TeamInfo& team)
{
	std::uint32_t flags = TEAM_PRESENT;
	if (teamId == Spring::GetGaiaTeamID())
		flags |= TEAM_GAIA;
	if (team.isAI)
		flags |= TEAM_AI;
	return flags;
}

UnitDefRecord RecordOf(int id, const IconTypes& icons)
{
	const Spring::UnitDef def = Spring::GetUnitDef(id);
	UnitDefRecord record{};
	record.id = static_cast<std::uint32_t>(id);
	record.iconType = icons.IndexOf(def.iconType);
	record.flags = DEF_PRESENT;
	if (def.canFly)
		record.flags |= DEF_CAN_FLY;
	if (def.isImmobile)
		record.flags |= DEF_BUILDING;
	if (IsCommander(id))
		record.flags |= DEF_COMMANDER;
	record.techLevel = TechLevelOf(id);
	record.footprintX = static_cast<float>(def.xsize * Spring::SQUARE_SIZE);
	record.footprintZ = static_cast<float>(def.zsize * Spring::SQUARE_SIZE);
	// Both fields are written even if the name is cut: && would skip the model's copy.
	const bool nameWhole = CopyString(record.name, def.name);
	if (!(CopyString(record.model, def.modelName) && nameWhole))
		record.flags |= DEF_TRUNCATED;
	if (const auto model = Spring::GetUnitDefModel(id)) // loaded already; otherwise filled in when its first unit appears
		FillModel(record, *model);
	return record;
}

IconType IconTypeOf(const Spring::IconType& from)
{
	IconType type;
	type.name = from.name;
	type.bitmap = from.bitmap;
	type.size = from.size;
	type.distance = from.distance;
	type.radiusAdjust = from.radiusAdjust;
	type.drawOrder = from.drawOrder;
	std::copy_n(from.texCoords, 4, type.texCoords);
	return type;
}

// Height, radius and textures of a definition record (unit or feature) from its model.
template <class Record> void FillModelFields(Record& record, const Spring::Model& model, std::uint32_t known, std::uint32_t truncated)
{
	record.height = model.height;
	record.radius = model.radius;
	bool whole = CopyString(record.textures[0], model.tex1);
	whole = CopyString(record.textures[1], model.tex2) && whole;
	if (!whole)
		record.flags |= truncated;
	record.flags |= known;
}

} // namespace

MapInfoRecord MakeMapInfo()
{
	const Spring::GroundExtremes extremes = Spring::GetGroundExtremes();
	const Spring::MapInfo info = Spring::GetMapInfo();
	MapInfoRecord map{};
	if (extremes.initMinHeight < 0.0f && !info.voidWater)
		map.flags |= MAP_HAS_WATER;
	if (info.voidWater)
		map.flags |= MAP_VOID_WATER;
	map.minHeight = extremes.initMinHeight;
	map.maxHeight = extremes.initMaxHeight;
	CopyColour(map.waterSurfaceColour, info.waterSurfaceColor);
	CopyColour(map.waterPlaneColour, info.waterPlaneColor);
	CopyString(map.name, info.name);
	CopyString(map.fileName, info.fileName);
	return map;
}

LightingRecord MakeLighting()
{
	const Spring::MapInfo info = Spring::GetMapInfo();
	LightingRecord lighting{};
	CopyColour(lighting.sunDirection, info.sunDir);
	lighting.specularExponent = info.specularExponent;
	CopyColour(lighting.modelAmbient, info.modelAmbientColor);
	CopyColour(lighting.modelDiffuse, info.modelDiffuseColor);
	CopyColour(lighting.modelSpecular, info.modelSpecularColor);
	return lighting;
}

GroundRecord MakeGround()
{
	const Spring::MapInfo info = Spring::GetMapInfo();
	GroundRecord ground{};
	if (info.splatDetailNormalDiffuseAlpha)
		ground.flags |= GROUND_DIFFUSE_ALPHA;
	std::copy_n(info.splatTexScales, 4, ground.splatScales);
	std::copy_n(info.splatTexMults, 4, ground.splatMults);
	CopyColour(ground.ambient, info.groundAmbientColor);
	CopyColour(ground.diffuse, info.groundDiffuseColor);
	CopyColour(ground.specular, info.groundSpecularColor);
	bool whole = CopyString(ground.detailTex, info.detailTexName);
	whole &= CopyString(ground.splatDistrTex, info.splatDistrTexName);
	for (std::size_t i = 0; i < GROUND_SPLATS && i < info.splatDetailNormalTexNames.size(); ++i)
		whole &= CopyString(ground.splatDetailNormalTex[i], info.splatDetailNormalTexNames[i]);
	whole &= CopyString(ground.blendNormalsTex, info.blendNormalsTexName);
	whole &= CopyString(ground.specularTex, info.specularTexName);
	if (!whole)
		ground.flags |= GROUND_TRUNCATED;
	return ground;
}

WaterRecord MakeWater()
{
	const Spring::WaterRendering w = Spring::GetWaterRendering();
	WaterRecord water{};
	water.flags = WATER_PRESENT;
	CopyColour(water.absorb, w.absorb);
	CopyColour(water.baseColour, w.baseColor);
	CopyColour(water.minColour, w.minColor);
	water.surfaceAlpha = w.surfaceAlpha;
	water.ambientFactor = w.ambientFactor;
	CopyColour(water.specularColour, w.specularColor);
	water.specularFactor = w.specularFactor;
	water.specularPower = w.specularPower;
	water.fresnelMin = w.fresnelMin;
	water.fresnelMax = w.fresnelMax;
	water.fresnelPower = w.fresnelPower;
	return water;
}

std::uint32_t UnitDefCount()
{
	return static_cast<std::uint32_t>(Spring::GetUnitDefCount()) + 1;
}

void FillUnitDefs(std::span<UnitDefRecord> records, const IconTypes& icons)
{
	for (std::uint32_t id = 1; id < records.size(); ++id)
		records[id] = RecordOf(static_cast<int>(id), icons);
}

IconTypes ReadIconTypes()
{
	std::vector<IconType> types;
	for (const Spring::IconType& type: Spring::ReadIconTypes())
		types.push_back(IconTypeOf(type));
	return IconTypes(std::move(types));
}

void FillModel(UnitDefRecord& record, const Spring::Model& model)
{
	FillModelFields(record, model, DEF_MODEL_KNOWN, DEF_TRUNCATED);
}

void FillModel(FeatureDefRecord& record, const Spring::Model& model)
{
	FillModelFields(record, model, FEATURE_DEF_MODEL_KNOWN, FEATURE_DEF_TRUNCATED);
}

std::uint32_t TeamCount()
{
	return static_cast<std::uint32_t>(Spring::GetTeamCount());
}

std::uint32_t TeamColour(int teamId)
{
	return Spring::GetTeamColor(teamId);
}

TeamRecord TeamRecordOf(int teamId)
{
	const Spring::TeamInfo team = Spring::GetTeamInfo(teamId);
	TeamRecord record{};
	record.id = static_cast<std::uint32_t>(teamId);
	record.allyTeam = static_cast<std::uint32_t>(team.allyTeam);
	record.colour = TeamColour(teamId);
	record.flags = TeamFlags(teamId, team);
	if (!CopyString(record.name, TeamName(teamId, team)))
		record.flags |= TEAM_TRUNCATED;
	return record;
}

} // namespace RenderInterface
