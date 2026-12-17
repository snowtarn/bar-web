#include "RenderInterfaceClickOrder.h"
#include "RenderInterfaceClick.h"
#include "RenderInterfaceOrderPath.h"

#include "Game/GameHelper.h"
#include "Game/GlobalUnsynced.h"
#include "Game/SelectedUnitsHandler.h"
#include "Game/UI/GuiHandler.h"
#include "Sim/Features/Feature.h"
#include "Sim/Features/FeatureHandler.h"
#include "Sim/Misc/LosHandler.h"
#include "Sim/Misc/TeamHandler.h"
#include "Sim/Units/CommandAI/Command.h"
#include "Sim/Units/BuildInfo.h"
#include "Sim/Units/CommandAI/CommandDescription.h"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitDefHandler.h"
#include "Sim/Units/UnitHandler.h"

namespace RenderInterface {

namespace {

bool SeenUnit(const CUnit& unit)
{
	const int allyTeam = gu->myAllyTeam;
	if (unit.noSelect)
		return false;
	return teamHandler.Ally(unit.allyteam, allyTeam) || gu->spectatingFullView ||
		losHandler->InRadar(&unit, allyTeam) || (unit.losStatus[allyTeam] & (LOS_INLOS | LOS_CONTRADAR)) != 0;
}

const CUnit* UnitOf(const ClickTarget& target)
{
	if (target.kind != TargetKind::Unit)
		return nullptr;
	const CUnit* unit = unitHandler.GetUnit(target.id);
	return (unit != nullptr && SeenUnit(*unit)) ? unit : nullptr;
}

const CFeature* FeatureOf(const ClickTarget& target)
{
	if (target.kind != TargetKind::Feature)
		return nullptr;
	const CFeature* feature = featureHandler.GetFeature(target.id);
	if (feature == nullptr)
		return nullptr;
	return (gu->spectatingFullView || feature->IsInLosForAllyTeam(gu->myAllyTeam)) ? feature : nullptr;
}

// The target as the player sees it: what is not seen is only ground.
ClickTarget SeenTarget(const ClickTarget& target)
{
	if (UnitOf(target) != nullptr || FeatureOf(target) != nullptr)
		return target;
	return {TargetKind::Ground, 0, target.ground};
}

// The selection's command of this id as the GUI offers it, laid out afresh when the selection changed.
const SCommandDescription* OfferedCommand(std::int32_t commandId)
{
	if (selectedUnitsHandler.CommandsChanged())
		guihandler->LayoutIcons(true);
	for (const SCommandDescription& description: guihandler->commands)
		if (description.id == commandId && !description.disabled)
			return &description;
	return nullptr;
}

ClickUse UseOf(int type)
{
	switch (type) {
		case CMDTYPE_ICON: return ClickUse::None;
		case CMDTYPE_ICON_MAP:
		case CMDTYPE_ICON_FRONT: return ClickUse::Ground;
		case CMDTYPE_ICON_UNIT: return ClickUse::Unit;
		case CMDTYPE_ICON_UNIT_OR_MAP: return ClickUse::UnitOrGround;
		case CMDTYPE_ICON_AREA: return ClickUse::Area;
		case CMDTYPE_ICON_UNIT_OR_AREA: return ClickUse::UnitOrArea;
		case CMDTYPE_ICON_UNIT_FEATURE_OR_AREA: return ClickUse::UnitFeatureOrArea;
		case CMDTYPE_ICON_UNIT_OR_RECTANGLE: return ClickUse::UnitOrRectangle;
		default: return ClickUse::Refused;
	}
}

// The engine's ZeroRadiusAllowed (GuiHandler.cpp): area commands that a click on the ground alone does not give.
bool ZeroRadiusAllowed(std::int32_t commandId)
{
	switch (commandId) {
		case CMD_CAPTURE:
		case CMD_GUARD:
		case CMD_LOAD_UNITS:
		case CMD_RECLAIM:
		case CMD_REPAIR:
		case CMD_RESTORE:
		case CMD_RESURRECT: return false;
		default: return true;
	}
}

std::int32_t CommandOf(const ClickAction& click, const ClickTarget& seen)
{
	if (click.commandId)
		return *click.commandId;
	return selectedUnitsHandler.GetDefaultCmd(UnitOf(seen), FeatureOf(seen));
}

// A building placed at the ground point as the GUI places one: on the build grid, facing the
// GUI's way, and only where it can be built; none otherwise.
std::optional<Command> BuildCommandAt(std::int32_t commandId, const ClickTarget& target, std::uint8_t options)
{
	const UnitDef* unitDef = unitDefHandler->GetUnitDefByID(-commandId);
	if (unitDef == nullptr)
		return std::nullopt;
	const float3 ground{target.ground[0], target.ground[1], target.ground[2]};
	BuildInfo build(unitDef, ground, guihandler->buildFacing);
	build.pos = CGameHelper::Pos2BuildPos(build, false);
	CFeature* feature = nullptr;
	if (!CGameHelper::TestUnitBuildSquare(build, feature, gu->myAllyTeam, false))
		return std::nullopt;
	return build.CreateCommand(options);
}

// The GUI's chosen command is done with when its order was given without Shift, as in the GUI.
void FinishGuiCommand(std::int32_t commandId, std::uint8_t options)
{
	const int index = guihandler->inCommand;
	const bool chosen = index >= 0 && static_cast<std::size_t>(index) < guihandler->commands.size() &&
		guihandler->commands[index].id == commandId;
	if (chosen && (options & SHIFT_KEY) == 0)
		guihandler->SetActiveCommand(-1, false);
}

std::optional<std::int32_t> ApplyBuildClick(std::int32_t commandId, const ClickAction& click)
{
	const std::optional<Command> command = BuildCommandAt(commandId, click.target, click.options);
	if (!command)
		return std::nullopt;
	GiveAsGui(*command);
	FinishGuiCommand(commandId, click.options);
	return commandId;
}

} // namespace

std::optional<std::int32_t> ApplyClick(const ClickAction& click)
{
	if (selectedUnitsHandler.selectedUnits.empty())
		return std::nullopt;
	const ClickTarget seen = SeenTarget(click.target);
	const std::int32_t commandId = CommandOf(click, seen);
	const SCommandDescription* offered = OfferedCommand(commandId);
	if (offered == nullptr)
		return std::nullopt;
	if (offered->type == CMDTYPE_ICON_BUILDING)
		return ApplyBuildClick(commandId, click);
	const ClickRules rules{click.commandId.has_value(), ZeroRadiusAllowed(commandId), commandId != CMD_RESURRECT};
	const auto params = ClickParams(UseOf(offered->type), seen, rules, unitHandler.MaxUnits());
	if (!params)
		return std::nullopt;
	Command command(commandId, click.options);
	for (const float param: *params)
		command.PushParam(param);
	GiveAsGui(command);
	FinishGuiCommand(commandId, click.options);
	return commandId;
}

} // namespace RenderInterface
