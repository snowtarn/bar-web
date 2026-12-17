// Features (wrecks, rocks, trees and other map objects), read through the spring/ layer
// (engine-free) and written into the block's feature table (RenderInterfaceFeatureTable.h).
//
// The block starts with every feature the map loaded. After that the engine's
// call-ins name what changed: FeatureCreated, FeatureMoved (position; physics
// and Lua moves) and FeatureDestroyed only remember the id; GameFramePost reads
// those features and writes their slots. Changes without a
// call-in (Lua turning a feature, say) are caught by comparing a few slots each
// frame with their features, round robin, so every slot is checked within
// ROUND_ROBIN_FRAMES. Every slot write is announced in the event ring.
// Nothing here writes simulation state or calls anything that computes it.
#pragma once

#include "RenderInterfaceFeatureTable.h"
#include "RenderInterfaceOrientation.h"
#include "RenderInterfaceShots.h"

#include <cstdint>
#include <span>
#include <vector>

namespace Spring {
struct FeatureState;
}

namespace RenderInterface {

// Records for feature definition ids 0..FeatureDefCount()-1.
std::uint32_t FeatureDefCount();
void FillFeatureDefs(std::span<FeatureDefRecord> records);
std::uint32_t FeatureCapacity();

struct FeatureStats {
	std::uint64_t created = 0;
	std::uint64_t removed = 0;
	std::uint64_t moved = 0;     // slots rewritten for a live feature
	std::uint64_t caughtByRoundRobin = 0;
	std::uint32_t initial = 0;   // features in the block at its start
	std::uint32_t liveMax = 0;
	std::uint32_t defsWithModel = 0;
	std::uint32_t trees = 0;     // live features drawn as engine trees, at the start
	std::uint64_t frames = 0;
	double seconds = 0.0;
};

class Features {
public:
	static constexpr std::uint32_t ROUND_ROBIN_FRAMES = 64;

	explicit Features(Block& block);

	void Created(int featureId);
	void Moved(int featureId);
	void Destroyed(int featureId);

	// Writes every feature there is (once, before the block runs).
	void PublishAll(std::int32_t frame);
	// Writes what changed since the last frame; returns the slots written.
	std::uint32_t Publish(std::int32_t frame);
	void LogSummary() const;

private:
	void Mark(std::uint32_t id);
	bool WriteIfChanged(std::uint32_t id, std::int32_t frame);
	void PublishModel(const Spring::FeatureState& feature);
	void RoundRobin(std::int32_t frame);

	Block& block;
	FeatureTable table;
	EventRing ring;
	OrientationCache orientations;
	std::vector<std::uint8_t> marked;     // per feature id: in `dirty`
	std::vector<std::uint32_t> dirty;     // created or moved since the last frame
	std::vector<std::uint32_t> gone;      // destroyed since the last frame
	std::vector<bool> modelKnown;         // per feature definition id
	std::vector<EventRecord> events;      // this frame's
	std::uint32_t cursor = 0;             // the round robin's next id
	std::uint32_t written = 0;            // slots written this frame
	FeatureStats stats;
};

} // namespace RenderInterface
