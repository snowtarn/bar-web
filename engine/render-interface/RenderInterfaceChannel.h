// The command channel's messages (CommandMessage) read as what the engine is
// asked to do: a selection change, an order, a key's actions, a key, a click, a request
// for LuaUI's data source or input for LuaUI's admitted panels, or a refusal when
// a message is malformed. Engine-free, so it is unit-tested
// natively; RenderInterfaceInput applies the result to the engine.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <variant>
#include <vector>

namespace RenderInterface {

struct SelectAction {
	SelectMode mode;
	std::vector<std::uint32_t> unitIds;
};

struct OrderAction {
	std::int32_t commandId;
	std::uint8_t options;
	std::vector<float> params;
};

// A key's actions, in its bindings' order, with the modifier keys held.
struct KeyActions {
	std::vector<std::string> lines;
	std::uint8_t options;
};

// What a click is on: a unit, a feature or only the ground, and the ground point.
struct ClickTarget {
	TargetKind kind;
	std::uint32_t id;
	std::array<float, 3> ground;
};

// A click: the engine's default command (no commandId) or the chosen one, on its target.
struct ClickAction {
	std::optional<std::int32_t> commandId;
	ClickTarget target;
	std::uint8_t options;
};

// A request for LuaUI's data source; its answer carries `id`.
struct LuaRequest {
	std::uint32_t id;
	std::string text;
	std::uint8_t options; // the modifier keys held while LuaUI answers
};

// A key of the page's keyboard going down, repeating or up, as SDL names it, with the modifier
// keys held (command option bits).
struct KeyEvent {
	KeyEdge edge;
	std::int32_t keyCode;
	std::int32_t scanCode;
	std::uint8_t options;
};

// Input for LuaUI's admitted panels, one event per line, for the UI bridge to take.
struct UiInputAction {
	std::vector<std::string> lines;
};

struct RefusedAction {};

using ChannelAction =
	std::variant<RefusedAction, SelectAction, OrderAction, KeyActions, ClickAction, LuaRequest, UiInputAction, KeyEvent>;

ChannelAction ActionOf(const CommandMessage& message);

// The non-empty lines of `text`.
std::vector<std::string> LinesOf(const std::string& text);

} // namespace RenderInterface
