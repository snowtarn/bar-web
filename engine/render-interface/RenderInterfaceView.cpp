#include "RenderInterfaceView.h"


#include "SpringGame.h"
#include "SpringLos.h"
#include "SpringThreads.h"
#include "SpringUnits.h"

#include <algorithm>
#include <chrono>

namespace RenderInterface {

namespace {

constexpr int GRID_ROWS_PER_TASK = 32; // rows of the grid one worker thread makes at a time

constexpr std::uint8_t LOS_STATUS_BITS = VIEW_LOS | VIEW_RADAR | VIEW_PREV_LOS | VIEW_CONT_RADAR;
static_assert(VIEW_LOS == Spring::LOS_INLOS && VIEW_RADAR == Spring::LOS_INRADAR &&
	VIEW_PREV_LOS == Spring::LOS_PREVLOS && VIEW_CONT_RADAR == Spring::LOS_CONTRADAR);

LosLayer LayerOf(const Spring::LosMap& map)
{
	return {map.counts, map.width, map.height, map.mipLevel};
}

} // namespace

GridLayers LayersOf(int allyTeam)
{
	const Spring::LosMaps maps = Spring::GetLosMaps(allyTeam);
	return {LayerOf(maps.los), LayerOf(maps.airLos), LayerOf(maps.radar), LayerOf(maps.sonar), LayerOf(maps.jammer),
		LayerOf(maps.sonarJammer), Spring::GetGlobalLos(allyTeam)};
}

UnitView UnitViewOf(int unitId, int allyTeam)
{
	const std::uint8_t status = static_cast<std::uint8_t>(Spring::GetUnitLosState(unitId, allyTeam) & LOS_STATUS_BITS);
	UnitView view{static_cast<std::uint8_t>(status | (Spring::GetUnitLeavesGhost(unitId) ? VIEW_LEAVES_GHOST : 0)), {NO_UNIT, {}}};
	if ((status & (VIEW_LOS | VIEW_RADAR)) == VIEW_RADAR) {
		const Spring::Float3 error = Spring::GetUnitPositionError(unitId, allyTeam);
		view.error = {static_cast<std::uint32_t>(unitId), {error.x, error.y, error.z}};
	}
	return view;
}

void SetGridDimensions(Dimensions& dims)
{
	const Spring::LosMapSize size = Spring::GetLosMapSize();
	dims.gridWidth = static_cast<std::uint32_t>(size.width);
	dims.gridHeight = static_cast<std::uint32_t>(size.height);
	dims.gridCellSize = static_cast<float>(Spring::SQUARE_SIZE << size.mipLevel);
}

void View::ApplyRequest(Block& block, const ViewRequest& request, std::int32_t frame)
{
	const bool valid = request.allyTeam >= 0 && request.allyTeam < Spring::GetAllyTeamCount();
	allyTeam = valid ? request.allyTeam : NO_ALLY_TEAM;
	sinceFrame = frame;
	block.PublishViewStatus(allyTeam, sinceFrame, request.sequence);
	if (allyTeam == NO_ALLY_TEAM)
		return;
	CollectAll();
	PublishUnits(block, frame);
	PublishGrid(block, frame);
}

void View::Begin(std::size_t units)
{
	ids.resize(units);
	flags.resize(units);
	errors.resize(units);
}

void View::Collect(std::size_t index, int unitId)
{
	const UnitView view = UnitViewOf(unitId, allyTeam);
	ids[index] = static_cast<std::uint32_t>(unitId);
	flags[index] = view.flags;
	errors[index] = view.error;
}

// Every unit, on this thread (a request applied on the draw tick).
void View::CollectAll()
{
	const std::vector<int> active = Spring::GetAllUnits();
	Begin(active.size());
	for (std::size_t i = 0; i < active.size(); ++i)
		Collect(i, active[i]);
}

void View::Publish(Block& block, std::int32_t frame)
{
	if (allyTeam == NO_ALLY_TEAM)
		return;
	PublishUnits(block, frame);
	if ((frame - sinceFrame) % VIEW_GRID_FRAMES == 0)
		PublishGrid(block, frame);
}

void View::PublishUnits(Block& block, std::int32_t frame)
{
	contacts.clear();
	for (const RadarErrorRecord& e: errors)
		if (e.id != NO_UNIT)
			contacts.push_back(e);
	bytesWritten += block.PublishUnitFlags(frame, allyTeam, ids, flags);
	bytesWritten += sizeof(ViewPartHeader) + block.PublishRadarErrors(frame, allyTeam, contacts) * sizeof(RadarErrorRecord);
}

void View::PublishGrid(Block& block, std::int32_t frame)
{
	const auto start = std::chrono::steady_clock::now();
	const ViewStatus& status = block.View();
	cells.resize(std::size_t(status.gridWidth) * status.gridHeight);
	const GridLayers layers = LayersOf(allyTeam);
	grids.Prepare(layers);
	const int rows = static_cast<int>(status.gridHeight);
	// on the engine's worker threads, idle while the exporter runs; each band of rows by one task
	Spring::ForEachInParallel(0, rows, GRID_ROWS_PER_TASK, [&](int first) {
		grids.MakeRows(layers, cells, first, std::min(first + GRID_ROWS_PER_TASK, rows));
	});
	if (block.PublishGrid(frame, allyTeam, cells))
		bytesWritten += sizeof(ViewPartHeader) + cells.size();
	++gridsMade;
	gridSeconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
}

} // namespace RenderInterface
