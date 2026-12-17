// One ally team's view, on request: each unit's line-of-sight status for
// it, its line-of-sight grid and its radar contacts' position errors, read through the
// spring/ layer (spring/SpringLos.h); engine-free.
#pragma once

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceGrid.h"

#include <cstdint>
#include <vector>

namespace RenderInterface {

// The grid's size and cell (the engine's line-of-sight map) for the block's dimensions.
void SetGridDimensions(Dimensions& dims);

// A unit as an ally team sees it: its view flags (VIEW_*) and, if it is a radar
// contact out of sight, its radar position error (id NO_UNIT otherwise).
struct UnitView {
	std::uint8_t flags;
	RadarErrorRecord error;
};
UnitView UnitViewOf(int unitId, int allyTeam);

// The engine's line-of-sight maps an ally team's grid is made from.
GridLayers LayersOf(int allyTeam);

class View {
public:
	// A new request: the status and every part at once (on the draw tick, also while paused).
	void ApplyRequest(Block& block, const ViewRequest& request, std::int32_t frame);

	// After a simulation frame, with the unit records: Begin with the units'
	// count, then Collect each unit (by its index; any thread, each index by
	// one), then Publish the unit flags, the radar errors and, when due, the grid.
	void Begin(std::size_t units);
	void Collect(std::size_t index, int unitId);
	void Publish(Block& block, std::int32_t frame);
	std::int32_t AllyTeam() const { return allyTeam; }

	// Bytes written so far (feed statistics) and how often the grid was made.
	std::uint64_t bytesWritten = 0;
	std::uint32_t gridsMade = 0;
	double gridSeconds = 0.0;

private:
	void CollectAll();
	void PublishUnits(Block& block, std::int32_t frame);
	void PublishGrid(Block& block, std::int32_t frame);

	std::int32_t allyTeam = NO_ALLY_TEAM;
	std::int32_t sinceFrame = -1;
	std::vector<std::uint32_t> ids;
	std::vector<std::uint8_t> flags;
	std::vector<RadarErrorRecord> errors; // by index; id NO_UNIT: not a radar contact
	std::vector<RadarErrorRecord> contacts; // the radar contacts among them
	std::vector<std::uint8_t> cells;
	GridMaker grids;
};

} // namespace RenderInterface
