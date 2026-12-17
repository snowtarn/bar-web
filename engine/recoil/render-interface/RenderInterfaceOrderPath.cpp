#include "RenderInterfaceOrderPath.h"

#include "Game/SelectedUnitsHandler.h"
#include "Sim/Units/CommandAI/Command.h"
#include "System/EventHandler.h"

namespace RenderInterface {

void GiveAsGui(const Command& command)
{
	if (!eventHandler.CommandNotify(command))
		selectedUnitsHandler.GiveCommand(command);
}

} // namespace RenderInterface
