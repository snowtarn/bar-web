#include "RenderInterfaceChannel.h"

#include <optional>
#include <sstream>

namespace RenderInterface {

namespace {

constexpr std::uint8_t CLICK_PARAMS = 3; // a click's ground point: x, y, z

bool KnownMode(std::uint8_t mode)
{
	return mode <= static_cast<std::uint8_t>(SelectMode::Remove);
}

bool KnownEdge(std::uint8_t edge)
{
	return edge <= static_cast<std::uint8_t>(KeyEdge::Repeat);
}

bool KnownTarget(std::uint8_t kind)
{
	return kind <= static_cast<std::uint8_t>(TargetKind::Feature);
}

ChannelAction SelectOf(const CommandMessage& message)
{
	if (!KnownMode(message.mode) || message.unitCount > MAX_COMMAND_UNITS)
		return RefusedAction{};
	return SelectAction{
		static_cast<SelectMode>(message.mode),
		{message.unitIds, message.unitIds + message.unitCount},
	};
}

ChannelAction OrderOf(const CommandMessage& message)
{
	if (message.paramCount > MAX_COMMAND_PARAMS)
		return RefusedAction{};
	return OrderAction{
		message.commandId,
		message.options,
		{message.params, message.params + message.paramCount},
	};
}

std::optional<std::vector<std::string>> TextLinesOf(const CommandMessage& message)
{
	if (message.textLength > MAX_COMMAND_TEXT)
		return std::nullopt;
	std::vector<std::string> lines = LinesOf({message.text, message.textLength});
	if (lines.empty())
		return std::nullopt;
	return lines;
}

ChannelAction KeyActionsOf(const CommandMessage& message)
{
	std::optional<std::vector<std::string>> lines = TextLinesOf(message);
	if (!lines)
		return RefusedAction{};
	return KeyActions{std::move(*lines), message.options};
}

ChannelAction UiInputOf(const CommandMessage& message)
{
	std::optional<std::vector<std::string>> lines = TextLinesOf(message);
	if (!lines)
		return RefusedAction{};
	return UiInputAction{std::move(*lines)};
}

ChannelAction ClickOf(const CommandMessage& message, std::optional<std::int32_t> commandId)
{
	if (message.paramCount != CLICK_PARAMS || !KnownTarget(message.targetKind))
		return RefusedAction{};
	const ClickTarget target{
		static_cast<TargetKind>(message.targetKind),
		message.targetId,
		{message.params[0], message.params[1], message.params[2]},
	};
	return ClickAction{commandId, target, message.options};
}

ChannelAction KeyEventOf(const CommandMessage& message)
{
	if (!KnownEdge(message.mode))
		return RefusedAction{};
	return KeyEvent{static_cast<KeyEdge>(message.mode), message.commandId,
		static_cast<std::int32_t>(message.targetId), message.options};
}

ChannelAction LuaRequestOf(const CommandMessage& message)
{
	if (message.textLength == 0 || message.textLength > MAX_COMMAND_TEXT)
		return RefusedAction{};
	return LuaRequest{static_cast<std::uint32_t>(message.commandId), {message.text, message.textLength}, message.options};
}

} // namespace

std::vector<std::string> LinesOf(const std::string& text)
{
	std::vector<std::string> lines;
	std::istringstream in(text);
	for (std::string line; std::getline(in, line);)
		if (!line.empty())
			lines.push_back(line);
	return lines;
}

ChannelAction ActionOf(const CommandMessage& message)
{
	switch (static_cast<CommandKind>(message.kind)) {
		case CommandKind::Select: return SelectOf(message);
		case CommandKind::Order: return OrderOf(message);
		case CommandKind::Action: return KeyActionsOf(message);
		case CommandKind::DefaultClick: return ClickOf(message, std::nullopt);
		case CommandKind::CommandClick: return ClickOf(message, message.commandId);
		case CommandKind::LuaRequest: return LuaRequestOf(message);
		case CommandKind::UiInput: return UiInputOf(message);
		case CommandKind::Key: return KeyEventOf(message);
		default: return RefusedAction{};
	}
}

} // namespace RenderInterface
