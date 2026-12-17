#include "RenderInterfaceClick.h"

namespace RenderInterface {

namespace {

using Params = std::optional<std::vector<float>>;

Params Point(const ClickTarget& target)
{
	return std::vector<float>{target.ground[0], target.ground[1], target.ground[2]};
}

Params UnitId(const ClickTarget& target)
{
	return std::vector<float>{static_cast<float>(target.id)};
}

bool OnUnit(const ClickTarget& target)
{
	return target.kind == TargetKind::Unit;
}

// An area command's click: on a feature (if it takes one), on a unit (if it
// takes one), else a point of radius 0 when the command was chosen.
Params AreaClick(ClickUse use, const ClickTarget& target, const ClickRules& rules, std::uint32_t maxUnits)
{
	if (target.kind == TargetKind::Feature && use == ClickUse::UnitFeatureOrArea)
		return std::vector<float>{static_cast<float>(maxUnits + target.id)};
	if (OnUnit(target) && use != ClickUse::Area)
		return rules.onUnit ? UnitId(target) : std::nullopt;
	if (!rules.chosen || !rules.zeroRadius)
		return std::nullopt;
	return std::vector<float>{target.ground[0], target.ground[1], target.ground[2], 0.0f};
}

} // namespace

Params ClickParams(ClickUse use, const ClickTarget& target, const ClickRules& rules, std::uint32_t maxUnits)
{
	switch (use) {
		case ClickUse::None: return std::vector<float>{};
		case ClickUse::Ground: return Point(target);
		case ClickUse::Unit: return OnUnit(target) ? UnitId(target) : std::nullopt;
		case ClickUse::UnitOrGround: return OnUnit(target) ? UnitId(target) : Point(target);
		case ClickUse::Area:
		case ClickUse::UnitOrArea:
		case ClickUse::UnitFeatureOrArea: return AreaClick(use, target, rules, maxUnits);
		case ClickUse::UnitOrRectangle:
			if (OnUnit(target))
				return UnitId(target);
			return rules.chosen ? Point(target) : std::nullopt;
		case ClickUse::Refused: return std::nullopt;
	}
	return std::nullopt;
}

} // namespace RenderInterface
