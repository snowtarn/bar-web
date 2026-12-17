#include "RecorderOnRequest.h"

#include "RenderInterfaceDetails.h"
#include "RenderInterfaceView.h"
#include "generated/RenderInterfaceLayout.h"

#include "SpringLos.h"
#include "SpringUnits.h"

namespace Recorder {

using namespace RenderInterface;

OnRequest::OnRequest(std::uint32_t maxUnits)
	: allyTeams(static_cast<std::uint32_t>(Spring::GetAllyTeamCount()))
	, view(maxUnits, allyTeams)
	, details(maxUnits)
{
}

void OnRequest::Collect(FrameRecord& r, std::int32_t frame)
{
	CollectView(r, frame);
	if (frame % DETAILS_FRAMES == 0)
		CollectDetails(r, frame);
}

// Every ally team's unit flags and radar contacts, and every VIEW_GRID_FRAMES its grid.
void OnRequest::CollectView(FrameRecord& r, std::int32_t frame)
{
	const std::vector<int> active = Spring::GetAllUnits();
	ids.resize(active.size());
	flags.resize(active.size());
	for (std::size_t i = 0; i < active.size(); ++i)
		ids[i] = static_cast<std::uint32_t>(active[i]);
	for (std::uint32_t allyTeam = 0; allyTeam < allyTeams; ++allyTeam) {
		contacts.clear();
		for (std::size_t i = 0; i < active.size(); ++i) {
			const UnitView unit = UnitViewOf(active[i], static_cast<int>(allyTeam));
			flags[i] = unit.flags;
			if (unit.error.id != NO_UNIT)
				contacts.push_back(unit.error);
		}
		view.Flags(r, allyTeam, ids, flags);
		view.Radar(r, allyTeam, contacts);
		if (frame % VIEW_GRID_FRAMES != 0)
			continue;
		const GridLayers layers = LayersOf(static_cast<int>(allyTeam));
		cells.resize(std::size_t(layers.los.width) * layers.los.height);
		grids.Make(layers, cells);
		view.Grid(r, allyTeam, cells);
	}
}

void OnRequest::CollectDetails(FrameRecord& r, std::int32_t frame)
{
	for (const int unit: Spring::GetAllUnits())
		details.Unit(r, DetailsOf(static_cast<std::uint32_t>(unit), frame));
}

} // namespace Recorder
