// The render interface's reads of the map, named after the Lua API where Lua has a counterpart.
// Engine-free declarations; engine/recoil/spring/SpringMap.cpp reads the engine.
#pragma once

#include "SpringValues.h"

#include <span>
#include <string>
#include <vector>

namespace Spring {

// Spring.GetGroundExtremes(): its first two values, the heightmap's lowest and highest point at
// the start.
struct GroundExtremes {
	float initMinHeight;
	float initMaxHeight;
};
GroundExtremes GetGroundExtremes();

// No Lua counterpart (Spring.GetGroundHeight reads one point): the synced heights at the map's
// square corners, (Game.mapSizeX / 8 + 1) by (Game.mapSizeZ / 8 + 1), row by row. Valid for the game.
struct CornerHeights {
	std::span<const float> heights;
	int width;
	int height;
};
CornerHeights GetCornerHeights();

// No single Lua counterpart: the map's own settings as its files give them (the engine's CMapInfo).
// gl.GetSun, gl.GetMapRendering and gl.GetWaterRendering give the values the engine draws with
// now, which start as these and which Lua can change; the render interface reads these once.
struct MapInfo {
	std::string name; // Game.mapName
	std::string fileName; // no Lua counterpart: the map archive's file name (CGameSetup::MapFileName)
	bool voidWater;
	Float3 waterSurfaceColor;
	Float3 waterPlaneColor;
	// the sun
	Float3 sunDir;
	float specularExponent;
	Float3 modelAmbientColor;
	Float3 modelDiffuseColor;
	Float3 modelSpecularColor;
	Float3 groundAmbientColor;
	Float3 groundDiffuseColor;
	Float3 groundSpecularColor;
	// the ground's textures (SMF maps)
	bool splatDetailNormalDiffuseAlpha;
	float splatTexScales[4];
	float splatTexMults[4];
	std::string detailTexName;
	std::string splatDistrTexName;
	std::vector<std::string> splatDetailNormalTexNames;
	std::string blendNormalsTexName;
	std::string specularTexName;
};
MapInfo GetMapInfo();

// Spring.GetWind(): its first three values, the wind's direction times its strength.
Float3 GetWind();

// gl.GetWaterRendering(key) for these keys: the water as the engine draws it now.
struct WaterRendering {
	Float3 absorb;
	Float3 baseColor;
	Float3 minColor;
	float surfaceAlpha;
	float ambientFactor;
	Float3 specularColor;
	float specularFactor;
	float specularPower;
	float fresnelMin;
	float fresnelMax;
	float fresnelPower;
};
WaterRendering GetWaterRendering();

} // namespace Spring
