#include "RenderInterfaceFeatures.h"
#include "RenderInterfaceTables.h"


#include "SpringDefs.h"
#include "SpringFeatures.h"
#include "SpringGame.h"

#include <algorithm>
#include <chrono>
#include <cstring>

namespace RenderInterface {

namespace {

FeatureDefRecord RecordOf(int id)
{
	const Spring::FeatureDef def = Spring::GetFeatureDef(id);
	FeatureDefRecord record{};
	record.id = static_cast<std::uint32_t>(id);
	record.flags = FEATURE_DEF_PRESENT;
	if (def.drawType >= Spring::DRAWTYPE_TREE) {
		record.flags |= FEATURE_DEF_TREE;
		record.treeType = static_cast<std::uint32_t>(def.drawType - Spring::DRAWTYPE_TREE);
	}
	if (def.drawType == Spring::DRAWTYPE_NONE)
		record.flags |= FEATURE_DEF_NOT_DRAWN;
	record.footprintX = static_cast<float>(def.xsize * Spring::SQUARE_SIZE);
	record.footprintZ = static_cast<float>(def.zsize * Spring::SQUARE_SIZE);
	// Both fields are written even if the name is cut (a feature named with 32 or more characters
	// still has its model path): && would skip the second copy.
	const bool nameWhole = CopyString(record.name, def.name);
	if (!(CopyString(record.model, def.modelName) && nameWhole))
		record.flags |= FEATURE_DEF_TRUNCATED;
	if (const auto model = Spring::GetFeatureDefModel(id)) // loaded already; otherwise filled in when its first feature appears
		FillModel(record, *model);
	return record;
}

Directions DirectionsOf(const Spring::FeatureState& feature)
{
	return {{feature.right.x, feature.right.y, feature.right.z}, {feature.up.x, feature.up.y, feature.up.z},
		{feature.front.x, feature.front.y, feature.front.z}};
}

// The slot's fields that describe the feature (not its sequence, frame or flags).
bool SameFeature(const FeatureRecord& a, const FeatureRecord& b)
{
	return a.featureDefId == b.featureDefId && a.team == b.team &&
		std::memcmp(a.position, b.position, sizeof(a.position)) == 0 &&
		std::memcmp(a.orientation, b.orientation, sizeof(a.orientation)) == 0;
}

} // namespace

std::uint32_t FeatureDefCount()
{
	return static_cast<std::uint32_t>(Spring::GetFeatureDefCount());
}

void FillFeatureDefs(std::span<FeatureDefRecord> records)
{
	const std::uint32_t count = FeatureDefCount();
	for (std::uint32_t id = 1; id < records.size() && id < count; ++id)
		records[id] = RecordOf(static_cast<int>(id));
}

std::uint32_t FeatureCapacity()
{
	return Spring::MAX_FEATURES;
}

Features::Features(Block& block)
	: block(block)
	, table(block)
	, ring(block)
	, orientations(table.Capacity())
	, marked(table.Capacity(), 0)
{
	const auto defs = block.BeginFeatureDefs();
	FillFeatureDefs(defs);
	modelKnown.resize(defs.size());
	for (std::size_t i = 0; i < defs.size(); ++i) {
		modelKnown[i] = (defs[i].flags & FEATURE_DEF_MODEL_KNOWN) != 0;
		stats.defsWithModel += modelKnown[i];
	}
	block.EndFeatureDefs();
	dirty.reserve(table.Capacity());
	gone.reserve(table.Capacity());
}

void Features::Mark(std::uint32_t id)
{
	if (id >= marked.size() || marked[id] != 0)
		return;
	marked[id] = 1;
	dirty.push_back(id);
}

void Features::Created(int featureId)
{
	Mark(static_cast<std::uint32_t>(featureId));
}

void Features::Moved(int featureId)
{
	Mark(static_cast<std::uint32_t>(featureId));
}

void Features::Destroyed(int featureId)
{
	gone.push_back(static_cast<std::uint32_t>(featureId));
}

// The first feature of a definition brings its model: publish its size and textures.
void Features::PublishModel(const Spring::FeatureState& feature)
{
	const auto def = static_cast<std::size_t>(feature.featureDefID);
	if (def >= modelKnown.size() || modelKnown[def] || !feature.hasModel)
		return;
	const auto model = Spring::GetFeatureDefModel(feature.featureDefID);
	if (!model)
		return;
	FillModel(block.BeginFeatureDefs()[def], *model);
	block.EndFeatureDefs();
	modelKnown[def] = true;
}

// Writes the feature's slot if what it says changed; true if it wrote.
bool Features::WriteIfChanged(std::uint32_t id, std::int32_t frame)
{
	const auto feature = Spring::GetFeature(static_cast<int>(id));
	if (!feature)
		return false;
	FeatureRecord record{};
	record.frame = frame;
	record.featureDefId = static_cast<std::uint16_t>(feature->featureDefID);
	record.team = feature->team >= 0 && feature->team < NO_TEAM ? static_cast<std::uint8_t>(feature->team) : NO_TEAM;
	record.position[0] = feature->position.x;
	record.position[1] = feature->position.y;
	record.position[2] = feature->position.z;
	const PackedOrientation q = orientations.Get(id, DirectionsOf(*feature));
	std::copy(q.begin(), q.end(), record.orientation);
	const bool existed = table.Holds(id);
	if (existed && SameFeature(table.Slot(id), record))
		return false;
	PublishModel(*feature);
	table.Write(id, record);
	events.push_back(FeatureEvent(id, record, existed ? 0 : FEATURE_EVENT_CREATED));
	++written;
	++(existed ? stats.moved : stats.created);
	return true;
}

void Features::PublishAll(std::int32_t frame)
{
	const std::vector<int> ids = Spring::GetAllFeatures();
	for (const int id: ids) {
		WriteIfChanged(static_cast<std::uint32_t>(id), frame);
		const auto feature = Spring::GetFeature(id);
		stats.trees += feature && Spring::GetFeatureDef(feature->featureDefID).drawType >= Spring::DRAWTYPE_TREE;
	}
	stats.initial = static_cast<std::uint32_t>(ids.size());
	stats.created = 0;
	events.clear(); // the features the block starts with are not events
	table.EndFrame();
	stats.liveMax = stats.initial;
	written = 0;
}

void Features::RoundRobin(std::int32_t frame)
{
	const std::uint32_t capacity = table.Capacity();
	const std::uint32_t count = (capacity + ROUND_ROBIN_FRAMES - 1) / ROUND_ROBIN_FRAMES;
	for (std::uint32_t i = 0; i < count && capacity > 0; ++i) {
		const std::uint32_t id = cursor;
		cursor = (cursor + 1) % capacity;
		if (!Spring::GetFeature(static_cast<int>(id))) {
			if (!table.Remove(id, frame)) // a removal without a call-in (should not happen)
				continue;
			events.push_back(FeatureEvent(id, table.Slot(id), FEATURE_EVENT_REMOVED));
			++written;
			++stats.removed;
			continue;
		}
		stats.caughtByRoundRobin += WriteIfChanged(id, frame);
	}
}

std::uint32_t Features::Publish(std::int32_t frame)
{
	const auto start = std::chrono::steady_clock::now();
	written = 0;
	for (const std::uint32_t id: gone) {
		if (Spring::GetFeature(static_cast<int>(id)) && !table.Holds(id))
			continue; // created and destroyed and created again: written below
		if (!table.Remove(id, frame))
			continue;
		events.push_back(FeatureEvent(id, table.Slot(id), FEATURE_EVENT_REMOVED));
		++written;
		++stats.removed;
	}
	gone.clear();
	for (const std::uint32_t id: dirty) {
		marked[id] = 0;
		WriteIfChanged(id, frame);
	}
	dirty.clear();
	RoundRobin(frame);
	table.EndFrame();
	ring.Publish(events);
	events.clear();
	stats.liveMax = std::max(stats.liveMax, table.Live());
	++stats.frames;
	stats.seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
	return written;
}

void Features::LogSummary() const
{
	Spring::Echo("[RenderInterface] features: %u at the start (%u engine trees), %llu created, %llu removed, %llu rewritten "
		"(%llu found by the round robin), at most %u at once, %u definitions with a model at the start, %.2f us per frame, total %.3f s",
		stats.initial, stats.trees, static_cast<unsigned long long>(stats.created),
		static_cast<unsigned long long>(stats.removed), static_cast<unsigned long long>(stats.moved),
		static_cast<unsigned long long>(stats.caughtByRoundRobin), stats.liveMax, stats.defsWithModel,
		stats.seconds * 1e6 / static_cast<double>(std::max<std::uint64_t>(stats.frames, 1)), stats.seconds);
}

} // namespace RenderInterface
