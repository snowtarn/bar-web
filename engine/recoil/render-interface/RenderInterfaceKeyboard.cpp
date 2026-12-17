#include "RenderInterfaceKeyboard.h"

#include "Game/Action.h"
#include "Game/Game.h"
#include "Game/GameController.h"
#include "Game/SelectedUnitsHandler.h"
#include "Game/UI/GuiHandler.h"
#include "Game/UI/KeyBindings.h"
#include "Game/UI/KeyCodes.h"
#include "Game/UI/ScanCodes.h"
#include "Sim/Units/CommandAI/Command.h"
#include "System/Input/KeyInput.h"

#include <SDL_keycode.h>

#include <array>
#include <chrono>
#include <utility>

namespace RenderInterface {

namespace {

// Actions the page's engine never runs from a key, and why: they are unbound.
constexpr std::array<const char*, 7> UNBOUND_ACTIONS{
	"quitforce", // would stop the engine under the page; the page has its own end
	"reloadforce", // would restart the engine under the page
	"chat", // the engine's text input would take every later key; the page has no chat
	"chatall",
	"chatally",
	"chatspec",
	"pastetext", // the same text input
};

// The engine's command option bits and the modifier key each holds (SDL's left one).
constexpr std::array<std::pair<std::uint8_t, int>, 4> MODIFIER_KEYS{{
	{SHIFT_KEY, SDLK_LSHIFT},
	{CONTROL_KEY, SDLK_LCTRL},
	{ALT_KEY, SDLK_LALT},
	{META_KEY, SDLK_LGUI},
}};

void UnbindPageUnsafeActions()
{
	for (const char* action: UNBOUND_ACTIONS)
		if (!keyBindings.GetHotkeys(action).empty())
			keyBindings.ExecuteCommand(std::string("unbindaction ") + action);
}

// The GUI lays out the selection's commands when it draws, which a headless engine does not: the
// GUI's key handling finds a command among them.
void LayOutGuiCommands()
{
	if (guihandler != nullptr && selectedUnitsHandler.CommandsChanged())
		guihandler->LayoutIcons(true);
}

// Holds the modifier keys of `options` down (but `key` itself, which its own edge sets).
void HoldModifiers(std::uint8_t options, int key)
{
	for (const auto& [bit, modifier]: MODIFIER_KEYS)
		if (modifier != key)
			KeyInput::SetKeyEmulated(modifier, (options & bit) != 0);
}

void Hold(const KeyEvent& key)
{
	HoldModifiers(key.options, key.keyCode);
	KeyInput::SetKeyEmulated(key.keyCode, key.edge != KeyEdge::Release);
	KeyInput::Update(keyBindings.GetFakeMetaKey());
}

std::vector<std::string> LastActions()
{
	std::vector<std::string> lines;
	if (game == nullptr)
		return lines;
	for (const Action& action: game->GetLastActionList())
		lines.push_back(action.extra.empty() ? action.command : action.command + " " + action.extra);
	return lines;
}

std::uint32_t MicrosSince(std::chrono::steady_clock::time_point start)
{
	const auto elapsed = std::chrono::steady_clock::now() - start;
	return static_cast<std::uint32_t>(std::chrono::duration_cast<std::chrono::microseconds>(elapsed).count());
}

} // namespace

std::optional<KeyReport> ApplyKey(const KeyEvent& key)
{
	if (activeController == nullptr)
		return std::nullopt;
	const auto start = std::chrono::steady_clock::now();
	UnbindPageUnsafeActions();
	LayOutGuiCommands();
	Hold(key);
	const int keyCode = CKeyCodes::GetNormalizedSymbol(key.keyCode);
	const int scanCode = CScanCodes::GetNormalizedSymbol(key.scanCode);
	if (key.edge == KeyEdge::Release) {
		activeController->KeyReleased(keyCode, scanCode);
		return std::nullopt;
	}
	activeController->KeyPressed(keyCode, scanCode, key.edge == KeyEdge::Repeat);
	if (key.edge == KeyEdge::Repeat)
		return std::nullopt;
	return KeyReport{LastActions(), MicrosSince(start)};
}

} // namespace RenderInterface
