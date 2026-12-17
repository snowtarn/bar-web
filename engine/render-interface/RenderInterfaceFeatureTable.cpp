#include "RenderInterfaceFeatureTable.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>

namespace RenderInterface {

EventRecord FeatureEvent(std::uint32_t id, const FeatureRecord& record, std::uint8_t flags)
{
	EventRecord event{};
	event.frame = record.frame;
	event.type = static_cast<std::uint8_t>(EventType::Feature);
	event.weaponDefId = record.featureDefId;
	std::copy_n(record.position, 3, event.position);
	event.unitId = id;
	event.team = record.team;
	event.flags = flags;
	return event;
}

FeatureTable::FeatureTable(Block& block)
	: header(block.FeatureHeader())
	, slots(block.FeatureSlots())
{
}

void FeatureTable::Store(std::uint32_t id, const FeatureRecord& record)
{
	FeatureRecord& to = slots[id];
	BeginWrite(to.sequence);
	StoreBody(to, record);
	EndWrite(to.sequence);
	++writes;
}

bool FeatureTable::Write(std::uint32_t id, const FeatureRecord& record)
{
	if (id >= slots.size())
		return false;
	if (!Holds(id))
		++live;
	FeatureRecord written = record;
	written.flags = FEATURE_LIVE;
	Store(id, written);
	return true;
}

bool FeatureTable::Remove(std::uint32_t id, std::int32_t frame)
{
	if (!Holds(id))
		return false;
	FeatureRecord empty = slots[id];
	empty.frame = frame;
	empty.flags = 0;
	Store(id, empty);
	--live;
	return true;
}

void FeatureTable::EndFrame()
{
	StoreRelaxed(header.liveCount, live);
	StoreRelease(header.writes, writes);
}

} // namespace RenderInterface
