#include "RenderInterfaceCommandInbox.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <cstring>

namespace RenderInterface {

CommandInbox::CommandInbox()
{
	ring.slotCount = COMMAND_SLOTS;
	ring.messageBytes = sizeof(CommandMessage);
	ring.clickCommand = NO_CLICK_COMMAND;
}

std::vector<CommandMessage> CommandInbox::Take()
{
	const std::uint32_t written = LoadAcquire(ring.written);
	const std::uint32_t count = std::min<std::uint32_t>(written - taken, COMMAND_SLOTS);
	refused += written - taken - count; // overwritten before they were taken
	std::vector<CommandMessage> messages;
	messages.reserve(count);
	for (std::uint32_t sequence = written - count + 1; sequence != written + 1; ++sequence) {
		CommandMessage message;
		if (TakeSlot(sequence, message))
			messages.push_back(message);
		else
			++refused;
	}
	taken = written;
	return messages;
}

// Copies message `sequence` out of its slot; false if the slot holds another.
bool CommandInbox::TakeSlot(std::uint32_t sequence, CommandMessage& out) const
{
	const CommandMessage& slot = ring.messages[(sequence - 1) % COMMAND_SLOTS];
	std::memcpy(&out, &slot, sizeof(out));
	return out.sequence == sequence;
}

namespace {

// `lines`, one per line, as many whole lines as fit into a message's text.
std::string LinesText(const std::vector<std::string>& lines)
{
	std::string text;
	for (const std::string& line: lines) {
		const std::size_t bytes = text.size() + (text.empty() ? 0 : 1) + line.size();
		if (bytes > MAX_COMMAND_TEXT)
			break;
		text += (text.empty() ? "" : "\n") + line;
	}
	return text;
}

} // namespace

void CommandInbox::PublishKey(std::uint32_t sequence, std::uint32_t micros, const std::vector<std::string>& actions)
{
	const std::string text = LinesText(actions);
	BeginWrite(ring.keySequence);
	StoreRelaxed(ring.keyMessage, sequence);
	StoreRelaxed(ring.keyMicros, micros);
	StoreRelaxed(ring.keyActionsLength, static_cast<std::uint32_t>(text.size()));
	std::memcpy(ring.keyActions, text.data(), text.size());
	EndWrite(ring.keySequence);
}

void CommandInbox::Publish(const std::vector<std::uint32_t>& selected)
{
	StoreRelaxed(ring.refused, refused);
	StoreRelaxed(ring.clickCommand, clickCommand);
	PublishSelection(selected);
	StoreRelease(ring.applied, taken);
}

// Rewrites the ring's selection under its sequence lock, when it changed.
void CommandInbox::PublishSelection(const std::vector<std::uint32_t>& selected)
{
	if (selected == published)
		return;
	const std::size_t count = std::min<std::size_t>(selected.size(), MAX_SELECTION_IDS);
	BeginWrite(ring.selectionSequence);
	StoreRelaxed(ring.selectedCount, static_cast<std::uint32_t>(selected.size()));
	for (std::size_t i = 0; i < count; ++i)
		StoreRelaxed(ring.selectedUnits[i], selected[i]);
	EndWrite(ring.selectionSequence);
	published = selected;
}

} // namespace RenderInterface
