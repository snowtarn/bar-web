// The icon type table: the game's icon types as the engine's CIconHandler
// knows them (gamedata/icontypes.lua, plus its "default" type when the game
// defines none), in name order with "default" first, and the record each unit
// definition's iconType names. Engine-free, so it is unit-tested natively; the
// file is read in RenderInterfaceTables.cpp.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <span>
#include <string>
#include <vector>

namespace RenderInterface {

struct IconType {
	std::string name;
	std::string bitmap;
	float size = 1.0f;
	float distance = 1.0f;
	float drawOrder = 0.0f;
	bool radiusAdjust = false;
	float texCoords[4] = {0.0f, 0.0f, 1.0f, 1.0f};
};

// The engine's icon type when a game defines no "default".
IconType DefaultIconType();

class IconTypes {
public:
	explicit IconTypes(std::vector<IconType> types);

	std::uint32_t Count() const { return static_cast<std::uint32_t>(types.size()); }
	// The record of the icon type `name`; the default's (0) for a name the game does not define.
	std::uint32_t IndexOf(const std::string& name) const;
	void Fill(std::span<IconTypeRecord> records) const;

private:
	std::vector<IconType> types; // "default" first, then by name
};

} // namespace RenderInterface
