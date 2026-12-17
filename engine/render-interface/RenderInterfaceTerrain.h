// The terrain's changes: the rectangles of the heightmap the engine reports
// changed during a frame (seam S29 in CReadMap::UpdateHeightMapSynced), and
// writing them into the block: the heights into the heightmap region, the
// rectangles into the terrain log, under the log's sequence. Engine-free (the
// exporter passes the engine's heights in), so it is unit-tested natively.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <span>
#include <vector>

namespace RenderInterface {

class Block;

class TerrainLog {
public:
	// A rectangle of heightmap vertices changed, both ends included (the
	// engine's rectangle; clamped to the map when published).
	void Changed(int x1, int z1, int x2, int z2);

	// Writes the frame's rectangles: their heights from `heights` (the whole
	// heightmap, row by row, the block's size) into the block, then logs them.
	// More than TERRAIN_CHANGES_PER_FRAME are logged as their bounding
	// rectangle. Returns the rectangles logged.
	std::uint32_t Publish(Block& block, std::int32_t frame, std::span<const float> heights);

	std::span<const TerrainChangeRecord> Pending() const { return pending; }

private:
	std::vector<TerrainChangeRecord> pending;
	std::vector<TerrainChangeRecord> clamped; // reused by Publish
};

} // namespace RenderInterface
