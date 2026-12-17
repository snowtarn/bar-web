// The engine side of spring/SpringFeatures.h, next to the Lua functions in rts/Lua/LuaSyncedRead.cpp.

#include "SpringFeatures.h"

#include "Rendering/Models/3DModel.hpp"
#include "Sim/Features/Feature.h"
#include "Sim/Features/FeatureDef.h"
#include "Sim/Features/FeatureHandler.h"

namespace Spring {

namespace {

Float3 Of(const float3& v)
{
	return {v.x, v.y, v.z};
}

} // namespace

std::vector<int> GetAllFeatures()
{
	const auto& ids = featureHandler.GetActiveFeatureIDs();
	return {ids.begin(), ids.end()};
}

std::optional<FeatureState> GetFeature(int featureID)
{
	const CFeature* feature = featureHandler.GetFeature(featureID);
	if (feature == nullptr)
		return std::nullopt;
	return FeatureState{feature->def->id, feature->team, Of(feature->pos), Of(feature->frontdir), Of(feature->updir),
		Of(feature->rightdir), feature->model != nullptr};
}

} // namespace Spring
