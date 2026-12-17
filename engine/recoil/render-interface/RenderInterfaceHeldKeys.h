// The page's modifier keys (a message's command option bits) held down in the
// engine's key state while the message is applied, as the GUI's own key path
// has them: LuaUI's Spring.GetModKeyState and the GUI's queue key read them.
#pragma once

#include <array>
#include <cstdint>

namespace RenderInterface {

// Holds the modifier keys of `options` down while it lives, then puts back what was held.
class HeldModifiers {
public:
	explicit HeldModifiers(std::uint8_t options);
	~HeldModifiers();
	HeldModifiers(const HeldModifiers&) = delete;
	HeldModifiers& operator=(const HeldModifiers&) = delete;

private:
	std::array<bool, 4> held{};
};

} // namespace RenderInterface
