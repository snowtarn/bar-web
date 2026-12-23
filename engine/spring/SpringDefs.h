// The render interface's reads of unit, feature and weapon definitions, named after Lua's UnitDefs,
// FeatureDefs and WeaponDefs tables: each function returns what those tables give for the
// definition, only the values the render interface uses, in plain types. Where it differs from the
// table, its comment says how. Engine-free declarations; engine/recoil/spring/SpringDefs.cpp reads
// the engine.
#pragma once

#include "SpringValues.h"

#include <optional>
#include <string>
#include <vector>

namespace Spring {

// A definition's model, as UnitDefs[id].model.textures (tex1, tex2), .height and .radius give it, but
// only once the engine has loaded the model: Lua's tables load it when read, these never do.
struct Model {
	float height;
	float radius;
	std::string tex1;
	std::string tex2;
};

// #UnitDefs: unit definition ids run from 1 to the count (0 is no definition).
int GetUnitDefCount();

// UnitDefs[unitDefID]: name, modelname, iconType, xsize, zsize, canFly, isImmobile, isFactory,
// isBuilder, humanName, tooltip and buildpicname.
struct UnitDef {
	std::string name;
	std::string modelName;
	std::string iconType;
	int xsize; // in map squares (Game.squareSize elmos)
	int zsize;
	bool canFly;
	bool isImmobile;
	bool isFactory;
	bool isBuilder;
	std::string humanName;
	std::string tooltip;
	std::string buildPicName;
};
UnitDef GetUnitDef(int unitDefID);
std::optional<Model> GetUnitDefModel(int unitDefID);
// UnitDefs[unitDefID].customParams[key]; "" when the definition has no such key.
std::string GetUnitDefCustomParam(int unitDefID, const char* key);

// FeatureDefs' draw types (FeatureDefs[id].drawType): none, a model, and trees from 1 up.
constexpr int DRAWTYPE_NONE = -1;
constexpr int DRAWTYPE_MODEL = 0;
constexpr int DRAWTYPE_TREE = 1;

// The number of feature definition ids: they run from 0 to the count - 1 (#FeatureDefs + 1: id 0
// is the engine's own empty definition, which Lua's table leaves out).
int GetFeatureDefCount();

// FeatureDefs[featureDefID]: name, modelname, drawType, xsize, zsize.
struct FeatureDef {
	std::string name;
	std::string modelName;
	int drawType;
	int xsize;
	int zsize;
};
FeatureDef GetFeatureDef(int featureDefID);
std::optional<Model> GetFeatureDefModel(int featureDefID);

// #WeaponDefs: weapon definition ids run from 0 to the count - 1.
int GetWeaponDefCount();

// WeaponDefs[weaponDefID]: name, type, size, range, damageAreaOfEffect, damages (by armour type),
// gravityAffected, paralyzer, and of its visuals colorR, colorG, colorB, thickness and modelName (the name as the
// definition gives it: Lua's is the model's path the engine found for it; "" for none).
struct WeaponDef {
	std::string name;
	std::string type;
	float size;
	float range;
	float damageAreaOfEffect;
	std::vector<float> damages;
	bool gravityAffected;
	Float3 color;
	float thickness;
	std::string modelName;
	bool paralyzer;
};
WeaponDef GetWeaponDef(int weaponDefID);

// WeaponDefs[weaponDefID].customParams[key]; "" when the definition has no such key.
std::string GetWeaponDefCustomParam(int weaponDefID, const char* key);

} // namespace Spring
