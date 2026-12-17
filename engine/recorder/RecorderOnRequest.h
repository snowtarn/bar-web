// What the render interface's feed writes only on request, taken for every
// ally team and every unit after each frame, with the feed's own functions
// (UnitViewOf, DetailsOf, GridMaker) and so the same reads through the spring/
// layer: the feed and what it publishes are not changed. Engine-free; for
// RecorderTracks.h.
#pragma once

#include "RecorderBlockDiff.h"
#include "RecorderTracks.h"

#include "RenderInterfaceGrid.h"

#include <cstdint>
#include <vector>

namespace Recorder {

class OnRequest {
public:
	explicit OnRequest(std::uint32_t maxUnits);

	void Collect(FrameRecord& r, std::int32_t frame);

private:
	void CollectView(FrameRecord& r, std::int32_t frame);
	void CollectDetails(FrameRecord& r, std::int32_t frame);

	std::uint32_t allyTeams;
	ViewTrack view;
	DetailsTrack details;
	RenderInterface::GridMaker grids;
	std::vector<std::uint32_t> ids;
	std::vector<std::uint8_t> flags;
	std::vector<RenderInterface::RadarErrorRecord> contacts;
	std::vector<std::uint8_t> cells;
};

} // namespace Recorder
