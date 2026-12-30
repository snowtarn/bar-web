#include "RenderInterfaceUiEngine.h"

#include "Game/UI/GuiHandler.h"
#include "Lua/LuaUI.h"
#include "Sim/Units/CommandAI/CommandDescription.h"
#include "lib/lua/include/LuaInclude.h"

#include <string>
#include <string_view>

namespace RenderInterface {

namespace {

constexpr const char* BRIDGE_TABLE = "BarWebUI";

UiBridge* bound = nullptr; // the bridge LuaUI's functions reach

std::string_view OptionalString(lua_State* L, int index)
{
	std::size_t bytes = 0;
	const char* text = lua_isstring(L, index) ? lua_tolstring(L, index, &bytes) : nullptr;
	return text == nullptr ? std::string_view{} : std::string_view{text, bytes};
}

// Publish(list or nil, luaMs, stats): counts the draw tick with its statistics, and publishes the
// list when one is given (then returns whether it fit).
int Publish(lua_State* L)
{
	if (bound == nullptr)
		return 0;
	bound->CountDraw(static_cast<float>(luaL_optnumber(L, 2, 0.0)), OptionalString(L, 3));
	if (lua_isnoneornil(L, 1))
		return 0;
	std::size_t bytes = 0;
	const char* list = luaL_checklstring(L, 1, &bytes);
	lua_pushboolean(L, bound->PublishList({list, bytes}));
	return 1;
}

int TakeInput(lua_State* L)
{
	lua_newtable(L);
	if (bound == nullptr)
		return 1;
	int index = 1;
	for (const std::string& line: bound->TakeInput()) {
		lua_pushlstring(L, line.data(), line.size());
		lua_rawseti(L, -2, index++);
	}
	return 1;
}

bool HasBridgeTable(lua_State* L)
{
	lua_getfield(L, LUA_GLOBALSINDEX, BRIDGE_TABLE);
	const bool has = lua_istable(L, -1);
	lua_pop(L, 1);
	return has;
}

void PushFunction(lua_State* L, const char* name, lua_CFunction function)
{
	lua_pushcfunction(L, function);
	lua_setfield(L, -2, name);
}

} // namespace

void BindUiBridge(UiBridge& bridge)
{
	bound = &bridge;
	if (luaUI == nullptr)
		return;
	lua_State* L = luaUI->GetLuaState();
	if (HasBridgeTable(L))
		return;
	lua_newtable(L);
	PushFunction(L, "Publish", Publish);
	PushFunction(L, "TakeInput", TakeInput);
	lua_setfield(L, LUA_GLOBALSINDEX, BRIDGE_TABLE);
}

void UnbindUiBridge()
{
	bound = nullptr;
}

std::int32_t ActiveGuiCommand()
{
	if (guihandler == nullptr)
		return 0;
	const int index = guihandler->inCommand;
	if (index < 0 || static_cast<std::size_t>(index) >= guihandler->commands.size())
		return 0;
	return guihandler->commands[index].id;
}

} // namespace RenderInterface
