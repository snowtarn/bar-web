#include "RenderInterfaceHeldKeys.h"

#include "Sim/Units/CommandAI/Command.h"
#include "System/Input/KeyInput.h"

#include <SDL_keycode.h>

#include <utility>

namespace RenderInterface {

namespace {

// The engine's command option bits (CommandMessage::options) and the key modifier each stands for.
constexpr std::array<std::pair<std::uint8_t, int>, 4> MODIFIERS{{
	{SHIFT_KEY, KMOD_SHIFT},
	{CONTROL_KEY, KMOD_CTRL},
	{ALT_KEY, KMOD_ALT},
	{META_KEY, KMOD_GUI},
}};

} // namespace

HeldModifiers::HeldModifiers(std::uint8_t options)
{
	for (std::size_t i = 0; i < MODIFIERS.size(); ++i) {
		held[i] = KeyInput::GetKeyModState(MODIFIERS[i].second);
		KeyInput::SetKeyModState(MODIFIERS[i].second, (options & MODIFIERS[i].first) != 0);
	}
}

HeldModifiers::~HeldModifiers()
{
	for (std::size_t i = 0; i < MODIFIERS.size(); ++i)
		KeyInput::SetKeyModState(MODIFIERS[i].second, held[i]);
}

} // namespace RenderInterface
