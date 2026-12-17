// An order given the way the engine's GUI gives one: LuaUI's widgets may take
// it (CommandNotify); if none does, the selection gets it (GiveCommand), which
// sends it to the simulation through the client's net layer. Unsynced.
#pragma once

struct Command;

namespace RenderInterface {

void GiveAsGui(const Command& command);

} // namespace RenderInterface
