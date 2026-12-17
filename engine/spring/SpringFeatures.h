// The render interface's reads of features (wrecks, rocks, trees), named after the Lua API: each
// function reads what the Lua function of its name reads, for a reader with full view, and returns
// only the values the render interface uses, in plain types. Where it differs, its comment says how.
// Engine-free declarations; engine/recoil/spring/SpringFeatures.cpp reads the engine.
#pragma once

#include "SpringValues.h"

#include <optional>
#include <vector>

namespace Spring {

// Spring.GetAllFeatures().
std::vector<int> GetAllFeatures();

// What the render interface reads of one feature: Spring.GetFeatureDefID, Spring.GetFeatureTeam
// (the feature's team as the engine keeps it: Lua gives -1 for a feature of no ally team),
// Spring.GetFeaturePosition (its base position), and its direction vectors as Spring.GetUnitVectors
// gives a unit's (front, up, right; Spring.GetFeatureDirection gives the same three from the
// feature's transform matrix). hasModel: whether its model is loaded (no Lua counterpart).
struct FeatureState {
	int featureDefID;
	int team;
	Float3 position;
	Float3 front;
	Float3 up;
	Float3 right;
	bool hasModel;
};
// Empty for an id with no feature (Lua's functions return nothing).
std::optional<FeatureState> GetFeature(int featureID);

} // namespace Spring
