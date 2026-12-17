// A key's actions applied to the engine the way a key press runs its bindings
// (CGameInputReceiver::KeyPressed), with the message's modifier keys held as
// CGuiHandler::RunCustomCommands holds them: first the GUI, which gives the
// selection's commands bound to an action at once (wait, self-destruct, the
// states; CGuiHandler::SetActiveCommand), then the engine's action executors
// (CGame::ActionPressed: select, group, speed, cheats, luaui, ...), and when no
// action was taken there, LuaUI's widgets (GotChatMsg), as TryOnPressActions.
// A command that waits for a click on the map (attack, reclaim) is skipped: the
// page chooses those itself and sends the click. Release actions are not run.
// LuaUI counts as taking any action it is handed: the engine reports BAR's
// ConfigureLayout call as handled whatever it did (CLuaUI::ConfigureLayout). The
// log says which part took each key's actions. Unsynced.
#pragma once

#include "RenderInterfaceChannel.h"

namespace RenderInterface {

// Whether anything in the engine took one of the actions.
bool ApplyKeyActions(const KeyActions& keys);

} // namespace RenderInterface
