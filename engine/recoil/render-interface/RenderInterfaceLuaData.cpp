#include "RenderInterfaceLuaData.h"
#include "RenderInterfaceHeldKeys.h"

#include "Lua/LuaHandle.h"
#include "Lua/LuaUI.h"
#include "System/Log/ILog.h"

#include <lua.h>

namespace RenderInterface {

namespace {

constexpr const char* DATA_SOURCE = "BarWebData";

// The text of the call's first result, or its failure (`nil, message`, or no result).
Answer AnswerOf(lua_State* L, int results)
{
	if (results > 0 && lua_isstring(L, 1)) {
		std::size_t length = 0;
		const char* text = lua_tolstring(L, 1, &length);
		return {AnswerStatus::Ok, std::string(text, length)};
	}
	if (results > 1 && lua_isstring(L, 2))
		LOG_L(L_WARNING, "[RenderInterface] the data source failed: %s", lua_tostring(L, 2));
	return {AnswerStatus::Failed, {}};
}

} // namespace

Answer AskDataSource(const std::string& request, std::uint8_t options)
{
	if (luaUI == nullptr || !luaUI->HasXCall(DATA_SOURCE))
		return {AnswerStatus::NoSource, {}};
	lua_State* L = luaUI->GetLuaState();
	if (lua_gettop(L) != 0) // LuaUI is in the middle of a call: not a time to ask
		return {AnswerStatus::Failed, {}};
	const HeldModifiers modifiers(options);
	lua_pushlstring(L, request.data(), request.size());
	const Answer answer = AnswerOf(L, luaUI->XCall(L, DATA_SOURCE));
	lua_settop(L, 0);
	return answer;
}

} // namespace RenderInterface
