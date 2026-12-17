#include "RenderInterfaceKeyPath.h"
#include "RenderInterfaceHeldKeys.h"

#include "Game/Action.h"
#include "Game/Game.h"
#include "Game/SelectedUnitsHandler.h"
#include "Game/UI/GuiHandler.h"
#include "Game/UI/KeySet.h"
#include "Lua/LuaUI.h"
#include "Sim/Units/CommandAI/Command.h"
#include "Sim/Units/CommandAI/CommandDescription.h"
#include "System/Log/ILog.h"

#include <vector>

namespace RenderInterface {

namespace {

std::vector<Action> ActionsOf(const std::vector<std::string>& lines)
{
	return {lines.begin(), lines.end()};
}

bool WaitsForClick(int type)
{
	switch (type) {
		case CMDTYPE_ICON_MAP:
		case CMDTYPE_ICON_AREA:
		case CMDTYPE_ICON_UNIT:
		case CMDTYPE_ICON_UNIT_OR_MAP:
		case CMDTYPE_ICON_FRONT:
		case CMDTYPE_ICON_UNIT_OR_AREA:
		case CMDTYPE_ICON_UNIT_OR_RECTANGLE:
		case CMDTYPE_ICON_UNIT_FEATURE_OR_AREA:
		case CMDTYPE_ICON_BUILDING: return true;
		default: return false;
	}
}

// Whether the action names a selection's command that would wait for a click on the map
// (or, for a number, for the number when the action gives none).
bool ChoosesClickCommand(const Action& action)
{
	for (const SCommandDescription& description: guihandler->commands) {
		if (description.action != action.command)
			continue;
		if (WaitsForClick(description.type) || (description.type == CMDTYPE_NUMBER && action.extra.empty()))
			return true;
	}
	return false;
}

bool GuiTakes(const std::vector<Action>& actions)
{
	if (selectedUnitsHandler.CommandsChanged())
		guihandler->LayoutIcons(true);
	for (std::size_t i = 0; i < actions.size(); ++i) {
		if (ChoosesClickCommand(actions[i]))
			continue;
		if (guihandler->SetActiveCommand(actions[i], CKeySet(), static_cast<int>(i)))
			return true;
	}
	return false;
}

bool ExecutorTakes(const std::vector<Action>& actions)
{
	for (const Action& action: actions)
		if (game->ActionPressed(action, false))
			return true;
	return false;
}

bool LuaUITakes(const std::vector<Action>& actions)
{
	if (luaUI == nullptr)
		return false;
	bool taken = false;
	for (const Action& action: actions)
		taken |= luaUI->GotChatMsg(action.rawline, 0);
	return taken;
}

// Which part of the engine took the actions ("" if none did).
const char* TakerOf(const std::vector<Action>& actions)
{
	if (GuiTakes(actions))
		return "the GUI";
	if (ExecutorTakes(actions))
		return "an action executor";
	if (LuaUITakes(actions))
		return "LuaUI";
	return "";
}

} // namespace

bool ApplyKeyActions(const KeyActions& keys)
{
	const HeldModifiers modifiers(keys.options);
	const std::vector<Action> actions = ActionsOf(keys.lines);
	const char* taker = TakerOf(actions);
	LOG("[RenderInterface] actions \"%s\"%s: %s", keys.lines.front().c_str(), keys.lines.size() > 1 ? " ..." : "",
		*taker != '\0' ? taker : "nothing took them");
	return *taker != '\0';
}

} // namespace RenderInterface
