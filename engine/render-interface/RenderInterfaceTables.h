// The render interface's descriptive records, filled from the engine's state:
// the map, the unit definitions and the teams. Read through the spring/ layer; engine-free.
#pragma once

#include "RenderInterfaceIconTypes.h"
#include "SpringDefs.h"
#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <span>

namespace RenderInterface {

MapInfoRecord MakeMapInfo();
LightingRecord MakeLighting();
// The map's ground textures and ground light (CMapInfo::smf, ::splats, ::light).
GroundRecord MakeGround();
// The map's water as the engine draws it (CWaterRendering).
WaterRecord MakeWater();

// Records for unit definition ids 0..UnitDefCount()-1 (id 0 is not a definition).
std::uint32_t UnitDefCount();
// Each definition's iconType is its record in `icons`.
void FillUnitDefs(std::span<UnitDefRecord> records, const IconTypes& icons);
// The game's icon types (gamedata/icontypes.lua, read as CIconHandler reads it).
IconTypes ReadIconTypes();
// Height, radius and textures from a loaded model.
void FillModel(UnitDefRecord& record, const Spring::Model& model);
// The same for a feature definition.
void FillModel(FeatureDefRecord& record, const Spring::Model& model);

std::uint32_t TeamCount();
TeamRecord TeamRecordOf(int teamId);
// The team's colour now, as TeamRecord::colour (Lua can change it during the game).
std::uint32_t TeamColour(int teamId);

} // namespace RenderInterface
