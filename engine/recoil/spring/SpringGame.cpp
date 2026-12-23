// The engine side of spring/SpringGame.h.

#include "SpringGame.h"

#include "Game/Game.h"
#include "Game/GameSetup.h"
#include "Game/UI/GuiHandler.h"
#include "Lua/LuaParser.h"
#include "Sim/Misc/GlobalConstants.h"
#include "Sim/Misc/GlobalSynced.h"
#include "System/Config/ConfigHandler.h"
#include "System/FileSystem/FileHandler.h"
#include "System/FileSystem/VFSModes.h"
#include "System/Log/ILog.h"

#include <cstdarg>
#include <cstdio>

static_assert(Spring::SQUARE_SIZE == SQUARE_SIZE);
static_assert(Spring::GAME_SPEED == GAME_SPEED);
static_assert(Spring::MAX_FEATURES == MAX_FEATURES);

namespace Spring {

std::vector<IconType> ReadIconTypes()
{
	std::vector<IconType> types;
	LuaParser parser("gamedata/icontypes.lua", SPRING_VFS_MOD_BASE, SPRING_VFS_NONE);
	if (!parser.Execute()) {
		LOG_L(L_WARNING, "[RenderInterface] gamedata/icontypes.lua: %s", parser.GetErrorLog().c_str());
		return types;
	}
	const LuaTable root = parser.GetRoot();
	std::vector<std::string> names;
	root.GetKeys(names);
	for (const std::string& name: names) {
		const LuaTable table = root.SubTable(name);
		IconType type;
		type.name = name;
		type.bitmap = table.GetString("bitmap", "");
		type.size = table.GetFloat("size", 1.0f);
		type.distance = table.GetFloat("distance", 1.0f);
		type.radiusAdjust = table.GetBool("radiusAdjust", false);
		type.drawOrder = table.GetFloat("drawOrder", 0.0f);
		type.texCoords[0] = table.GetFloat("u0", 0.0f);
		type.texCoords[1] = table.GetFloat("v0", 0.0f);
		type.texCoords[2] = table.GetFloat("u1", 1.0f);
		type.texCoords[3] = table.GetFloat("v1", 1.0f);
		types.push_back(std::move(type));
	}
	return types;
}

int GetGameFrame()
{
	return gs->frameNum;
}

GameSpeed GetGameSpeed()
{
	return {gs->wantedSpeedFactor, gs->speedFactor, gs->paused || (game != nullptr && game->paused),
		gameSetup != nullptr ? gameSetup->maxSpeed : 0.0f};
}

void SendCommands(const std::vector<std::string>& commands)
{
	if (guihandler == nullptr)
		return;
	std::vector<std::string> actions;
	for (const std::string& command: commands)
		actions.push_back("@@" + command); // as Lua's: no key modifiers
	guihandler->RunCustomCommands(actions, false);
}

int GetConfigInt(const char* name)
{
	return configHandler->GetInt(name);
}

bool LoadFile(const std::string& path, std::vector<std::uint8_t>& into)
{
	CFileHandler file(path, SPRING_VFS_ZIP);
	into = std::move(file.GetBuffer());
	return file.LoadCode() == 1;
}

void Echo(const char* format, ...)
{
	char line[2048];
	va_list args;
	va_start(args, format);
	std::vsnprintf(line, sizeof(line), format, args);
	va_end(args);
	LOG("%s", line);
}

} // namespace Spring
