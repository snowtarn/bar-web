// A click message applied to the engine, as its GUI gives a click's order: what
// is under the pointer counts only if the player sees it (TraceRay::GuiTraceRay's
// rules); the command is the chosen one or the selection's default for the
// target (CSelectedUnitsHandler::GetDefaultCmd, which LuaUI's DefaultCommand
// may change); it must be one the selection offers (CGuiHandler::commands), and
// its parameters come from its type (RenderInterfaceClick). The order then takes
// the GUI's path, CommandNotify and GiveCommand. Unsynced.
#pragma once

#include "RenderInterfaceChannel.h"

#include <cstdint>
#include <optional>

namespace RenderInterface {

// The command given, or nothing when the click gives no order.
std::optional<std::int32_t> ApplyClick(const ClickAction& click);

} // namespace RenderInterface
