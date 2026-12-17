// A request to LuaUI's data source (a widget of ours, pages/player/replay/
// luaui-data-source.mjs), made through the engine's own cross-script call: the
// widget registers the Lua global `BarWebData`, a function from a request text
// to an answer text, and CLuaHandle::XCall runs it with the request on LuaUI's
// stack. The widget catches its own errors and returns them as `nil, message`.
// Unsynced; the draw tick, as every other call into LuaUI from the interface.
#pragma once

#include "RenderInterfaceAnswerOutbox.h"

#include <cstdint>
#include <string>

namespace RenderInterface {

// The data source's answer to `request`; NoSource when LuaUI has no such global,
// Failed when the source returned no text. The modifier keys of `options` (command option
// bits) are held while it answers.
Answer AskDataSource(const std::string& request, std::uint8_t options);

} // namespace RenderInterface
