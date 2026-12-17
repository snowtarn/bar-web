// The command channel applied to the engine, on the draw tick, as BAR's own
// interface does it: a selection change through the engine's selection (only
// the player's own units), an order through CommandNotify (LuaUI's widgets may
// take it) and then GiveCommand to the selection, which sends it to the
// simulation through the client's net layer; a key's actions as a key binding
// runs them (RenderInterfaceKeyPath); a key as the engine's keyboard gives one
// (RenderInterfaceKeyboard); a click as the GUI makes its order
// (RenderInterfaceClickOrder); a request to LuaUI's data source gives its
// answer (RenderInterfaceLuaData); input for LuaUI's admitted panels is kept for
// the UI bridge. Unsynced; never writes simulation state itself.
#pragma once

#include "RenderInterfaceAnswerOutbox.h"
#include "RenderInterfaceChannel.h"
#include "RenderInterfaceKeyboard.h"
#include "RenderInterfaceUi.h"

#include <cstdint>
#include <optional>
#include <vector>

namespace RenderInterface {

struct Applied {
	bool done; // false: refused, not allowed, or nothing took it
	std::optional<std::int32_t> clickCommand; // a click's order (none: not a click)
	std::optional<Answer> answer; // what LuaUI's data source said to a request
	std::optional<KeyReport> key = std::nullopt; // what a key press did
};

Applied ApplyAction(const ChannelAction& action, UiBridge& ui);
// The engine's selection, ascending.
std::vector<std::uint32_t> SelectedUnitIds();

} // namespace RenderInterface
