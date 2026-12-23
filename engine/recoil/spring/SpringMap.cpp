// The engine side of spring/SpringMap.h, next to the Lua functions in rts/Lua/LuaSyncedRead.cpp
// (GetGroundExtremes, GetWind) and LuaOpenGL.cpp (GetSun, GetMapRendering, GetWaterRendering).

#include "SpringMap.h"

#include "Game/GameSetup.h"
#include "Map/MapInfo.h"
#include "Map/ReadMap.h"
#include "Rendering/Env/WaterRendering.h"
#include "Sim/Misc/Wind.h"

namespace Spring {

namespace {

// The first three components (of a float3 or a float4's .xyz).
Float3 Of(const float* v)
{
	return {v[0], v[1], v[2]};
}

void Copy4(float (&to)[4], const float4& from)
{
	to[0] = from.x;
	to[1] = from.y;
	to[2] = from.z;
	to[3] = from.w;
}

} // namespace

GroundExtremes GetGroundExtremes()
{
	return {readMap->GetInitMinHeight(), readMap->GetInitMaxHeight()};
}

CornerHeights GetCornerHeights()
{
	const std::size_t count = static_cast<std::size_t>(mapDims.mapxp1) * static_cast<std::size_t>(mapDims.mapyp1);
	return {{readMap->GetCornerHeightMapSynced(), count}, mapDims.mapxp1, mapDims.mapyp1};
}

MapInfo GetMapInfo()
{
	const auto& light = mapInfo->light;
	const auto& smf = mapInfo->smf;
	MapInfo info{};
	info.name = mapInfo->map.name;
	info.fileName = gameSetup->MapFileName();
	info.voidWater = mapInfo->map.voidWater;
	info.waterSurfaceColor = Of(&mapInfo->water.surfaceColor.x);
	info.waterPlaneColor = Of(&mapInfo->water.planeColor.x);
	info.sunDir = Of(&light.sunDir.x);
	info.specularExponent = light.specularExponent;
	info.modelAmbientColor = Of(&light.modelAmbientColor.x);
	info.modelDiffuseColor = Of(&light.modelDiffuseColor.x);
	info.modelSpecularColor = Of(&light.modelSpecularColor.x);
	info.groundAmbientColor = Of(&light.groundAmbientColor.x);
	info.groundDiffuseColor = Of(&light.groundDiffuseColor.x);
	info.groundSpecularColor = Of(&light.groundSpecularColor.x);
	info.splatDetailNormalDiffuseAlpha = smf.splatDetailNormalDiffuseAlpha;
	Copy4(info.splatTexScales, mapInfo->splats.texScales);
	Copy4(info.splatTexMults, mapInfo->splats.texMults);
	info.detailTexName = smf.detailTexName;
	info.splatDistrTexName = smf.splatDistrTexName;
	info.splatDetailNormalTexNames = smf.splatDetailNormalTexNames;
	info.blendNormalsTexName = smf.blendNormalsTexName;
	info.specularTexName = smf.specularTexName;
	return info;
}

Float3 GetWind()
{
	return Of(&envResHandler.GetCurrentWindVec().x);
}

WaterRendering GetWaterRendering()
{
	const CWaterRendering& w = *waterRendering;
	return {Of(&w.absorb.x), Of(&w.baseColor.x), Of(&w.minColor.x), w.surfaceAlpha, w.ambientFactor,
		Of(&w.specularColor.x), w.specularFactor, w.specularPower, w.fresnelMin, w.fresnelMax, w.fresnelPower};
}

} // namespace Spring
