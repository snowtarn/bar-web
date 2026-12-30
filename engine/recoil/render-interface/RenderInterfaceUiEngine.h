// The UI channel's engine side: the bridge's functions in LuaUI (the global table `BarWebUI`:
// Publish(list or nil, luaMs, stats) -> published, TakeInput() -> {line, ...}), bound again whenever LuaUI
// lacks them (a new LuaUI), and the GUI's chosen command for the page.
#pragma once

#include "RenderInterfaceUi.h"

#include <cstdint>

namespace RenderInterface {

// Binds `bridge` to LuaUI, if LuaUI runs and does not have it yet.
void BindUiBridge(UiBridge& bridge);
void UnbindUiBridge();
// The command the engine's GUI has chosen for the next click (a build: −its unit definition), 0 for none.
std::int32_t ActiveGuiCommand();

} // namespace RenderInterface
