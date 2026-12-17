#include "RenderInterfaceInput.h"
#include "RenderInterfaceClickOrder.h"
#include "RenderInterfaceCommandInbox.h"
#include "RenderInterfaceKeyPath.h"
#include "RenderInterfaceLuaData.h"
#include "RenderInterfaceOrderPath.h"

#include "Game/GlobalUnsynced.h"
#include "Game/SelectedUnitsHandler.h"
#include "Sim/Misc/GlobalSynced.h"
#include "Sim/Units/CommandAI/Command.h"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitHandler.h"
#include "System/Log/ILog.h"

#include <algorithm>
#include <utility>
#include <variant>

namespace RenderInterface {

namespace {

// A unit the player may select: their own team's; any unit for a spectator (as the engine's own
// selection lets one: SelectedUnitsHandler, spectatingFullSelect) or with god mode.
CUnit* SelectableUnit(std::uint32_t id)
{
	CUnit* unit = unitHandler.GetUnit(id);
	if (unit == nullptr)
		return nullptr;
	const bool any = gu->spectatingFullSelect || gs->godMode != 0;
	return (unit->team == gu->myTeam || any) ? unit : nullptr;
}

bool ApplySelect(const SelectAction& select)
{
	if (select.mode == SelectMode::Set)
		selectedUnitsHandler.ClearSelected();
	for (const std::uint32_t id: select.unitIds) {
		CUnit* unit = SelectableUnit(id);
		if (unit == nullptr)
			continue;
		if (select.mode == SelectMode::Remove)
			selectedUnitsHandler.RemoveUnit(unit);
		else
			selectedUnitsHandler.AddUnit(unit);
	}
	return true;
}

bool ApplyOrder(const OrderAction& order)
{
	Command command(order.commandId, order.options);
	for (const float param: order.params)
		command.PushParam(param);
	GiveAsGui(command);
	return true;
}

const char* TargetName(TargetKind kind)
{
	switch (kind) {
		case TargetKind::Unit: return "unit";
		case TargetKind::Feature: return "feature";
		default: return "ground";
	}
}

Applied ApplyClickAction(const ClickAction& click)
{
	const std::optional<std::int32_t> given = ApplyClick(click);
	LOG("[RenderInterface] click on %s %u: %s %d", TargetName(click.target.kind), click.target.id,
		given ? "command" : "no order, command", given.value_or(click.commandId.value_or(-1)));
	return {given.has_value(), given.value_or(CommandInbox::NO_CLICK_COMMAND), std::nullopt};
}

struct Apply {
	UiBridge& ui;
	Applied operator()(const UiInputAction& input) const
	{
		return {ui.AddInput(input.lines), std::nullopt, std::nullopt};
	}
	Applied operator()(const RefusedAction&) const { return {false, std::nullopt, std::nullopt}; }
	Applied operator()(const SelectAction& select) const { return {ApplySelect(select), std::nullopt, std::nullopt}; }
	Applied operator()(const OrderAction& order) const { return {ApplyOrder(order), std::nullopt, std::nullopt}; }
	Applied operator()(const KeyActions& keys) const { return {ApplyKeyActions(keys), std::nullopt, std::nullopt}; }
	Applied operator()(const ClickAction& click) const { return ApplyClickAction(click); }
	Applied operator()(const KeyEvent& key) const
	{
		std::optional<KeyReport> report = ApplyKey(key);
		return {true, std::nullopt, std::nullopt, std::move(report)};
	}
	Applied operator()(const LuaRequest& request) const { return {true, std::nullopt, AskDataSource(request.text, request.options)}; }
};

} // namespace

Applied ApplyAction(const ChannelAction& action, UiBridge& ui)
{
	return std::visit(Apply{ui}, action);
}

std::vector<std::uint32_t> SelectedUnitIds()
{
	const auto& selected = selectedUnitsHandler.selectedUnits;
	std::vector<std::uint32_t> ids(selected.begin(), selected.end());
	std::sort(ids.begin(), ids.end());
	return ids;
}

} // namespace RenderInterface
