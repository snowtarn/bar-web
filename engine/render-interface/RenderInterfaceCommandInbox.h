// The engine side of the command ring (docs/snapshot.md, "Command channel"): the
// ring lies beside the block, never in it, so recordings never carry it; the
// locator gives its address. The renderer writes messages; the engine side takes
// them on its draw tick and publishes how far it got, the engine's selection, the
// last click's command and the last key press's actions. Engine-free, so it is
// unit-tested natively.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <string>
#include <vector>

namespace RenderInterface {

class CommandInbox {
public:
	CommandInbox();

	// The ring the renderer writes into (its address goes into the locator).
	CommandRing& Ring() { return ring; }

	// The messages written since the last call, in order (at most COMMAND_SLOTS).
	// A slot that does not hold the message expected, and a message overwritten
	// before it was taken, is counted as refused.
	std::vector<CommandMessage> Take();
	// Counts messages the caller refused (an unknown kind, a count out of range).
	void Refuse(std::uint32_t count) { refused += count; }
	// Notes the command a click message gave (NO_CLICK_COMMAND: none).
	void NoteClick(std::int32_t commandId) { clickCommand = commandId; }
	// Publishes key press message `sequence`: the actions the engine's bindings gave it (one
	// line each, as many as fit) and the microseconds it took.
	void PublishKey(std::uint32_t sequence, std::uint32_t micros, const std::vector<std::string>& actions);
	// Says the messages taken are applied, with the engine's selection now (ascending ids).
	void Publish(const std::vector<std::uint32_t>& selected);

	static constexpr std::int32_t NO_CLICK_COMMAND = -1;

private:
	bool TakeSlot(std::uint32_t sequence, CommandMessage& out) const;
	void PublishSelection(const std::vector<std::uint32_t>& selected);

	CommandRing ring{};
	std::uint32_t taken = 0; // messages taken so far
	std::uint32_t refused = 0;
	std::int32_t clickCommand = NO_CLICK_COMMAND;
	std::vector<std::uint32_t> published; // the selection in the ring
};

} // namespace RenderInterface
