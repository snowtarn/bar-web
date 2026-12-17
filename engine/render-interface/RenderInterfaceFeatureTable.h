// The feature table of the render interface, engine-free so that it is
// unit-tested natively: one slot per feature id, written in place under the
// slot's own sequence, and the event that announces each write.
#pragma once

#include "RenderInterfaceBlock.h"

#include <cstdint>
#include <span>

namespace RenderInterface {

// The event announcing that slot `id` now holds `record` (flags FEATURE_EVENT_*).
EventRecord FeatureEvent(std::uint32_t id, const FeatureRecord& record, std::uint8_t flags);

class FeatureTable {
public:
	explicit FeatureTable(Block& block);

	std::uint32_t Capacity() const { return static_cast<std::uint32_t>(slots.size()); }
	// Writes the feature into its slot (flags LIVE set here); false if the id is out of range.
	bool Write(std::uint32_t id, const FeatureRecord& record);
	// Empties the slot: flags 0, a new sequence, the rest as it was.
	bool Remove(std::uint32_t id, std::int32_t frame);
	bool Holds(std::uint32_t id) const { return id < slots.size() && (slots[id].flags & FEATURE_LIVE) != 0; }
	const FeatureRecord& Slot(std::uint32_t id) const { return slots[id]; }
	std::uint32_t Live() const { return live; }
	// Publishes liveCount and writes for the frame.
	void EndFrame();

private:
	void Store(std::uint32_t id, const FeatureRecord& record);

	FeatureTableHeader& header;
	std::span<FeatureRecord> slots;
	std::uint32_t live = 0;
	std::uint32_t writes = 0;
};

} // namespace RenderInterface
