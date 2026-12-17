// A click's order parameters from what the command takes, as the engine's GUI
// makes them for a click without a drag (CGuiHandler::GetCommand): a unit's id,
// a feature's id after the unit ids, a ground point, or a ground point with a
// zero radius. Engine-free, so it is unit-tested natively; the engine side says
// which use a command has (its CMDTYPE_*).
#pragma once

#include "RenderInterfaceChannel.h"

#include <cstdint>
#include <optional>
#include <vector>

namespace RenderInterface {

// What a command takes from a click, by its type in the engine.
enum class ClickUse {
	None, // nothing (CMDTYPE_ICON)
	Ground, // a point (CMDTYPE_ICON_MAP, CMDTYPE_ICON_FRONT)
	Unit, // a unit (CMDTYPE_ICON_UNIT)
	UnitOrGround, // a unit, else a point (CMDTYPE_ICON_UNIT_OR_MAP)
	Area, // a point and a radius (CMDTYPE_ICON_AREA)
	UnitOrArea, // a unit, else an area (CMDTYPE_ICON_UNIT_OR_AREA)
	UnitFeatureOrArea, // a feature or a unit, else an area (CMDTYPE_ICON_UNIT_FEATURE_OR_AREA)
	UnitOrRectangle, // a unit, else a point (CMDTYPE_ICON_UNIT_OR_RECTANGLE)
	Refused, // nothing a click gives (building, numbers, pages)
};

struct ClickRules {
	bool chosen; // the command was chosen (not the default): the ground alone may do
	bool zeroRadius; // the command takes an area of radius 0 (the engine's ZeroRadiusAllowed)
	bool onUnit; // the command takes a unit (not resurrect)
};

// The order's parameters, or nothing when the click gives no order.
std::optional<std::vector<float>> ClickParams(
	ClickUse use, const ClickTarget& target, const ClickRules& rules, std::uint32_t maxUnits);

} // namespace RenderInterface
