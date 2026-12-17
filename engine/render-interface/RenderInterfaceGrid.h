// The view's line-of-sight grid, made from the engine's line-of-sight maps
// (CLosMap counts, one map per kind of sight, each at its own mip level). Engine-free,
// so it is unit-tested natively; RenderInterfaceView reads the maps.
#pragma once

#include <cstdint>
#include <span>
#include <vector>

namespace RenderInterface {

// One CLosMap of one ally team: its counts, row by row (rows along z), and its
// mip level (a square is SQUARE_SIZE << mipLevel elmos).
struct LosLayer {
	std::span<const std::uint16_t> counts;
	int width = 0;
	int height = 0;
	int mipLevel = 0;
};

// What a grid is made of. The grid has the line of sight's cells; the jammer
// layers are the game's common ones (empty with separate jammers: not applied).
struct GridLayers {
	LosLayer los;
	LosLayer airLos;
	LosLayer radar;
	LosLayer sonar;
	LosLayer jammer;
	LosLayer sonarJammer;
	bool globalLos = false;
};

// Makes grids, keeping the per-column and per-row squares of the other layers
// between calls (they depend only on the layers' sizes).
class GridMaker {
public:
	// Writes los.width * los.height cells (GRID_* bits) into `cells`.
	void Make(const GridLayers& layers, std::span<std::uint8_t> cells);

	// The same in two steps, for several threads: Prepare once, then rows
	// [firstRow, endRow) by any thread (MakeRows only reads the maker).
	void Prepare(const GridLayers& layers);
	void MakeRows(const GridLayers& layers, std::span<std::uint8_t> cells, int firstRow, int endRow) const;

private:
	// For each line-of-sight column or row, the square of a layer holding the cell's middle.
	static void Squares(int cells, int losMip, int layerMip, int layerSize, std::vector<int>& out);

	static constexpr int LAYERS = 5; // air line of sight, radar, sonar, jammer, sonar jammer
	std::vector<int> columns[LAYERS];
	std::vector<int> rows[LAYERS];
};

} // namespace RenderInterface
