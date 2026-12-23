#include "RecorderBlockDiff.h"
#include "generated/RecorderRegions.h"

#include "generated/RenderInterfaceLayout.h"

#include <algorithm>
#include <cstddef>
#include <cstring>

namespace Recorder {

using namespace RenderInterface;

namespace {

void PutWord(std::vector<std::uint8_t>& out, std::uint32_t value)
{
	const std::size_t at = out.size();
	out.resize(at + 4);
	std::memcpy(out.data() + at, &value, 4);
}

void SetWord(std::vector<std::uint8_t>& out, std::size_t at, std::uint32_t value)
{
	std::memcpy(out.data() + at, &value, 4);
}

} // namespace

std::vector<std::uint8_t> RawFileHeader(std::span<const std::byte> block)
{
	std::vector<std::uint8_t> out;
	std::uint32_t version = 0;
	std::memcpy(&version, block.data() + offsetof(Header, version), 4);
	PutWord(out, RAW_MAGIC);
	PutWord(out, RAW_VERSION);
	PutWord(out, version);
	PutWord(out, static_cast<std::uint32_t>(block.size()));
	PutWord(out, RAW_ADDITIONS);
	while (out.size() < RAW_HEADER_BYTES)
		PutWord(out, 0);
	return out;
}

FrameRecord::FrameRecord(std::vector<std::uint8_t>& out)
	: out(out)
	, start(out.size())
{
	out.resize(out.size() + FRAME_HEADER_BYTES, 0);
}

void FrameRecord::Patch(std::uint32_t offset, std::span<const std::byte> bytes)
{
	PutWord(out, offset);
	PutWord(out, static_cast<std::uint32_t>(bytes.size()));
	const auto* data = reinterpret_cast<const std::uint8_t*>(bytes.data());
	out.insert(out.end(), data, data + bytes.size());
	++patches;
}

void FrameRecord::Track(std::uint32_t kind, std::uint32_t key, std::span<const std::uint8_t> bytes)
{
	PutWord(out, kind);
	PutWord(out, key);
	PutWord(out, static_cast<std::uint32_t>(bytes.size()));
	out.insert(out.end(), bytes.begin(), bytes.end());
	out.resize((out.size() + 3) & ~std::size_t(3), 0);
	++tracks;
}

void FrameRecord::Finish(std::int32_t frame)
{
	SetWord(out, start, static_cast<std::uint32_t>(out.size() - start));
	SetWord(out, start + 4, static_cast<std::uint32_t>(frame));
	SetWord(out, start + 8, patches);
	SetWord(out, start + 12, tracks);
}

BlockDiff::BlockDiff(std::span<const std::byte> block)
	: block(block)
	, tableSequences(std::size(TABLES), 0)
	, regionSequences(std::size(REGIONS), 0)
	, pieceSequences(Word(offsetof(Header, maxUnits)), 0)
{
	const std::uint32_t projectiles = Word(offsetof(Header, projectilesOffset));
	projectileSequences.resize(Word(projectiles + offsetof(ProjectileTableHeader, capacity)), 0);
	const std::uint32_t features = Word(offsetof(Header, featuresOffset));
	featureSequences.resize(Word(features + offsetof(FeatureTableHeader, capacity)), 0);
}

std::uint32_t BlockDiff::Word(std::uint32_t offset) const
{
	std::uint32_t value = 0;
	std::memcpy(&value, block.data() + offset, 4);
	return value;
}

void BlockDiff::Patch(FrameRecord& r, std::uint32_t offset, std::uint32_t length) const
{
	if (length > 0)
		r.Patch(offset, block.subspan(offset, length));
}

std::int32_t BlockDiff::Collect(FrameRecord& r)
{
	if (frames == 0)
		FirstPatches(r);
	std::uint32_t slot = 0;
	std::uint32_t unitCount = 0;
	SlotPatches(r, slot, unitCount);
	TablePatches(r);
	RegionPatches(r);
	PiecePatches(r, slot, unitCount);
	ProjectilePatches(r);
	std::vector<std::uint32_t> featureIds;
	EventPatches(r, featureIds);
	FeaturePatches(r, featureIds);
	TerrainPatches(r);
	++frames;
	return static_cast<std::int32_t>(Word(slot + offsetof(FrameSlotHeader, frame)));
}

// What is written once: the header, the heights, the terrain log's header and
// the feature table as the block was created (the regions written once follow
// in RegionPatches, the tables in TablePatches).
void BlockDiff::FirstPatches(FrameRecord& r)
{
	Patch(r, 0, Word(offsetof(Header, headerBytes)));
	const std::uint32_t heights = Word(offsetof(Header, heightmapWidth)) * Word(offsetof(Header, heightmapHeight));
	Patch(r, Word(offsetof(Header, heightmapOffset)), heights * 4);
	Patch(r, Word(offsetof(Header, terrainOffset)), sizeof(TerrainLogHeader));
	const std::uint32_t features = Word(offsetof(Header, featuresOffset));
	const std::uint32_t recordsAt = features + Word(features + offsetof(FeatureTableHeader, recordsOffset));
	Patch(r, features, recordsAt - features +
		static_cast<std::uint32_t>(featureSequences.size()) * Word(features + offsetof(FeatureTableHeader, recordBytes)));
	for (std::size_t i = 0; i < featureSequences.size(); ++i)
		featureSequences[i] = Word(recordsAt + static_cast<std::uint32_t>(i) * sizeof(FeatureRecord));
	featureWrites = Word(features + offsetof(FeatureTableHeader, writes));
}

void BlockDiff::RegionPatches(FrameRecord& r)
{
	for (std::size_t i = 0; i < std::size(REGIONS); ++i) {
		const Region& region = REGIONS[i];
		const std::uint32_t offset = Word(region.headerField);
		if (region.copy == Copy::Once) {
			if (frames == 0)
				Patch(r, offset, region.bytes);
			continue;
		}
		const std::uint32_t sequence = Word(offset);
		if (sequence == regionSequences[i] || (sequence & 1) != 0)
			continue;
		regionSequences[i] = sequence;
		Patch(r, offset, Word(offset + region.recordsOffsetAt) +
			Word(offset + region.countAt) * Word(offset + region.recordBytesAt));
	}
}

std::uint32_t BlockDiff::TableBytes(std::uint32_t offset) const
{
	return Word(offset + offsetof(TableHeader, recordsOffset)) +
		Word(offset + offsetof(TableHeader, count)) * Word(offset + offsetof(TableHeader, recordBytes));
}

void BlockDiff::TablePatches(FrameRecord& r)
{
	for (std::size_t i = 0; i < std::size(TABLES); ++i) {
		const std::uint32_t offset = Word(TABLES[i]);
		const std::uint32_t sequence = Word(offset);
		if (sequence == tableSequences[i] && frames > 0)
			continue;
		tableSequences[i] = sequence;
		Patch(r, offset, TableBytes(offset));
	}
}

// The latest frame's slot (its header and records) and the publish count.
void BlockDiff::SlotPatches(FrameRecord& r, std::uint32_t& slot, std::uint32_t& unitCount)
{
	const std::uint32_t published = Word(offsetof(Header, publishCount));
	const std::uint32_t index = (published + Word(offsetof(Header, frameSlotCount)) - 1) % Word(offsetof(Header, frameSlotCount));
	slot = Word(offsetof(Header, frameSlotOffset)) + index * Word(offsetof(Header, frameSlotBytes));
	unitCount = Word(slot + offsetof(FrameSlotHeader, unitCount));
	Patch(r, offsetof(Header, publishCount), 4);
	Patch(r, slot, Word(slot + offsetof(FrameSlotHeader, recordsOffset)) + unitCount * Word(offsetof(Header, unitRecordBytes)));
}

// Each of the frame's units whose piece entry changed: the entry and its records.
void BlockDiff::PiecePatches(FrameRecord& r, std::uint32_t slot, std::uint32_t unitCount)
{
	const std::uint32_t directory = Word(offsetof(Header, pieceDirectoryOffset));
	const std::uint32_t pool = Word(offsetof(Header, piecePoolOffset));
	const std::uint32_t recordBytes = Word(offsetof(Header, pieceRecordBytes));
	const std::uint32_t records = slot + Word(slot + offsetof(FrameSlotHeader, recordsOffset));
	const std::uint32_t stride = Word(offsetof(Header, unitRecordBytes));
	for (std::uint32_t u = 0; u < unitCount; ++u) {
		const std::uint32_t id = Word(records + u * stride);
		if (id >= pieceSequences.size())
			continue;
		const std::uint32_t entry = directory + id * sizeof(PieceDirectoryEntry);
		const std::uint32_t sequence = Word(entry);
		if (sequence == pieceSequences[id] || (sequence & 1) != 0)
			continue;
		pieceSequences[id] = sequence;
		Patch(r, entry, sizeof(PieceDirectoryEntry));
		const std::uint32_t count = Word(entry + offsetof(PieceDirectoryEntry, pieceCount)) & 0xffff;
		Patch(r, pool + Word(entry + offsetof(PieceDirectoryEntry, firstRecord)) * recordBytes, count * recordBytes);
	}
}

// The projectile table's header and the slots whose sequence changed, up to
// the highest slot in use now or at the last frame.
void BlockDiff::ProjectilePatches(FrameRecord& r)
{
	const std::uint32_t table = Word(offsetof(Header, projectilesOffset));
	const std::uint32_t recordsAt = table + Word(table + offsetof(ProjectileTableHeader, recordsOffset));
	const std::uint32_t recordBytes = Word(table + offsetof(ProjectileTableHeader, recordBytes));
	const std::uint32_t inUse = Word(table + offsetof(ProjectileTableHeader, slotsInUse));
	Patch(r, table, sizeof(ProjectileTableHeader));
	const std::uint32_t end = std::min<std::uint32_t>(std::max(inUse, projectileSlotsSeen), projectileSequences.size());
	for (std::uint32_t s = 0; s < end; ++s) {
		const std::uint32_t at = recordsAt + s * recordBytes;
		const std::uint32_t sequence = Word(at);
		if (sequence == projectileSequences[s])
			continue;
		projectileSequences[s] = sequence;
		Patch(r, at, recordBytes);
	}
	projectileSlotsSeen = inUse;
}

// The ring's header and the events published since the last frame (at most a
// ring's worth); collects the feature ids their Feature events name.
void BlockDiff::EventPatches(FrameRecord& r, std::vector<std::uint32_t>& featureIds)
{
	const std::uint32_t ring = Word(offsetof(Header, eventsOffset));
	const std::uint32_t capacity = Word(ring + offsetof(EventRingHeader, capacity));
	const std::uint32_t recordBytes = Word(ring + offsetof(EventRingHeader, recordBytes));
	const std::uint32_t recordsAt = ring + Word(ring + offsetof(EventRingHeader, recordsOffset));
	const std::uint32_t written = Word(ring + offsetof(EventRingHeader, written));
	Patch(r, ring, sizeof(EventRingHeader));
	const std::uint32_t first = written - std::min(written - eventsRead, capacity);
	for (std::uint32_t n = first; n != written;) {
		const std::uint32_t index = n % capacity;
		const std::uint32_t run = std::min(written - n, capacity - index);
		Patch(r, recordsAt + index * recordBytes, run * recordBytes);
		for (std::uint32_t k = 0; k < run; ++k) {
			const std::uint32_t at = recordsAt + (index + k) * recordBytes;
			if (((Word(at + offsetof(EventRecord, type)) & 0xff)) == static_cast<std::uint32_t>(EventType::Feature))
				featureIds.push_back(Word(at + offsetof(EventRecord, unitId)));
		}
		n += run;
	}
	eventsRead = written;
}

// The feature table's header and the slots named by events that changed; every
// slot that changed if the ring lost events.
void BlockDiff::FeaturePatches(FrameRecord& r, const std::vector<std::uint32_t>& featureIds)
{
	const std::uint32_t table = Word(offsetof(Header, featuresOffset));
	const std::uint32_t writes = Word(table + offsetof(FeatureTableHeader, writes));
	const std::uint32_t lost = Word(Word(offsetof(Header, eventsOffset)) + offsetof(EventRingHeader, lost));
	if (writes == featureWrites && lost == eventsLost)
		return;
	featureWrites = writes;
	Patch(r, table, sizeof(FeatureTableHeader));
	const std::uint32_t recordsAt = table + Word(table + offsetof(FeatureTableHeader, recordsOffset));
	auto copySlot = [&](std::uint32_t id) {
		if (id >= featureSequences.size())
			return;
		const std::uint32_t at = recordsAt + id * sizeof(FeatureRecord);
		const std::uint32_t sequence = Word(at);
		if (sequence == featureSequences[id] || (sequence & 1) != 0)
			return;
		featureSequences[id] = sequence;
		Patch(r, at, sizeof(FeatureRecord));
	};
	if (lost != eventsLost) {
		eventsLost = lost;
		for (std::uint32_t id = 0; id < featureSequences.size(); ++id)
			copySlot(id);
		return;
	}
	for (const std::uint32_t id: featureIds)
		copySlot(id);
}

// The terrain log's header when it changed, its new records (at most a log's
// worth; the whole heightmap if it lost some) and the heights of the
// rectangles they name, a patch per row.
void BlockDiff::TerrainPatches(FrameRecord& r)
{
	const std::uint32_t log = Word(offsetof(Header, terrainOffset));
	const std::uint32_t written = Word(log + offsetof(TerrainLogHeader, written));
	if (written == terrainRead)
		return;
	const std::uint32_t capacity = Word(log + offsetof(TerrainLogHeader, capacity));
	const std::uint32_t recordsAt = log + Word(log + offsetof(TerrainLogHeader, recordsOffset));
	const std::uint32_t heights = Word(offsetof(Header, heightmapOffset));
	const std::uint32_t width = Word(offsetof(Header, heightmapWidth));
	Patch(r, log, sizeof(TerrainLogHeader));
	if (written - terrainRead > capacity)
		Patch(r, heights, width * Word(offsetof(Header, heightmapHeight)) * 4);
	const std::uint32_t first = written - std::min(written - terrainRead, capacity);
	for (std::uint32_t n = first; n != written; ++n) {
		const std::uint32_t at = recordsAt + (n % capacity) * sizeof(TerrainChangeRecord);
		Patch(r, at, sizeof(TerrainChangeRecord));
		TerrainChangeRecord change{};
		std::memcpy(&change, block.data() + at, sizeof(change));
		for (std::uint32_t z = change.z1; z <= change.z2; ++z)
			Patch(r, heights + (z * width + change.x1) * 4, (change.x2 - change.x1 + 1) * 4);
	}
	terrainRead = written;
}

} // namespace Recorder
