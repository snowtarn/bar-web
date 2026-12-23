// The engine side of spring/SpringDefs.h, next to Lua's tables in rts/Lua/LuaUnitDefs.cpp,
// LuaFeatureDefs.cpp, LuaWeaponDefs.cpp and LuaUtils.cpp (PushModelTable).

#include "SpringDefs.h"

#include "Rendering/Models/3DModel.hpp"
#include "Sim/Features/FeatureDef.h"
#include "Sim/Features/FeatureDefHandler.h"
#include "Sim/Units/UnitDef.h"
#include "Sim/Units/UnitDefHandler.h"
#include "Sim/Weapons/WeaponDef.h"
#include "Sim/Weapons/WeaponDefHandler.h"

static_assert(Spring::DRAWTYPE_NONE == DRAWTYPE_NONE);
static_assert(Spring::DRAWTYPE_MODEL == DRAWTYPE_MODEL);
static_assert(Spring::DRAWTYPE_TREE == DRAWTYPE_TREE);

namespace Spring {

namespace {

std::optional<Model> ModelOf(const S3DModel* model)
{
	if (model == nullptr)
		return std::nullopt;
	return Model{model->height, model->radius, model->texs[0], model->texs[1]};
}

template <class Params> std::string Param(const Params& params, const char* key)
{
	const auto it = params.find(key);
	return it == params.end() ? std::string() : it->second;
}

} // namespace

int GetUnitDefCount()
{
	return static_cast<int>(unitDefHandler->NumUnitDefs());
}

UnitDef GetUnitDef(int unitDefID)
{
	const ::UnitDef& def = *unitDefHandler->GetUnitDefByID(unitDefID);
	return {def.name, def.modelName, def.iconName, def.xsize, def.zsize, def.canfly, def.IsImmobileUnit(),
		def.IsFactoryUnit(), def.IsBuilderUnit(), def.humanName, def.tooltip, def.buildPicName};
}

std::optional<Model> GetUnitDefModel(int unitDefID)
{
	return ModelOf(unitDefHandler->GetUnitDefByID(unitDefID)->model);
}

std::string GetUnitDefCustomParam(int unitDefID, const char* key)
{
	return Param(unitDefHandler->GetUnitDefByID(unitDefID)->customParams, key);
}

int GetFeatureDefCount()
{
	return static_cast<int>(featureDefHandler->GetFeatureDefsVec().size());
}

FeatureDef GetFeatureDef(int featureDefID)
{
	const ::FeatureDef& def = featureDefHandler->GetFeatureDefsVec()[featureDefID];
	return {def.name, def.modelName, def.drawType, def.xsize, def.zsize};
}

std::optional<Model> GetFeatureDefModel(int featureDefID)
{
	return ModelOf(featureDefHandler->GetFeatureDefsVec()[featureDefID].model);
}

int GetWeaponDefCount()
{
	return static_cast<int>(weaponDefHandler->NumWeaponDefs());
}

WeaponDef GetWeaponDef(int weaponDefID)
{
	const ::WeaponDef& def = weaponDefHandler->GetWeaponDefsVec()[weaponDefID];
	std::vector<float> damages(static_cast<std::size_t>(def.damages.GetNumTypes()));
	for (std::size_t i = 0; i < damages.size(); ++i)
		damages[i] = def.damages.Get(static_cast<int>(i));
	const float3& c = def.visuals.color;
	return {def.name, def.type, def.size, def.range, def.damages.damageAreaOfEffect, std::move(damages),
		def.gravityAffected, {c.x, c.y, c.z}, def.visuals.thickness, def.visuals.modelName, def.paralyzer};
}

std::string GetWeaponDefCustomParam(int weaponDefID, const char* key)
{
	return Param(weaponDefHandler->GetWeaponDefByID(weaponDefID)->customParams, key);
}

} // namespace Spring
