#include "RecorderTracks.h"

#include <algorithm>
#include <cstring>

namespace Recorder {

using namespace RenderInterface;

namespace {

template <class T> std::span<const std::uint8_t> BytesOf(std::span<const T> values)
{
	return {reinterpret_cast<const std::uint8_t*>(values.data()), values.size_bytes()};
}

bool SameRecords(std::span<const RadarErrorRecord> a, std::span<const RadarErrorRecord> b)
{
	return a.size() == b.size() && std::memcmp(a.data(), b.data(), a.size_bytes()) == 0;
}

} // namespace

ViewTrack::ViewTrack(std::uint32_t maxUnits, std::uint32_t allyTeams)
	: teams(allyTeams)
{
	for (Team& team: teams)
		team.flags.assign(maxUnits, 0);
}

void ViewTrack::Flags(FrameRecord& r, std::uint32_t allyTeam, std::span<const std::uint32_t> ids,
	std::span<const std::uint8_t> flags)
{
	if (allyTeam >= teams.size())
		return;
	std::vector<std::uint8_t>& stored = teams[allyTeam].flags;
	changed.clear();
	for (std::size_t i = 0; i < ids.size() && i < flags.size(); ++i) {
		if (ids[i] >= stored.size() || stored[ids[i]] == flags[i])
			continue;
		stored[ids[i]] = flags[i];
		changed.push_back(ids[i]);
		changed.push_back(flags[i]);
	}
	if (!changed.empty())
		r.Track(TRACK_VIEW_FLAGS, allyTeam, BytesOf(std::span<const std::uint32_t>(changed)));
}

void ViewTrack::Grid(FrameRecord& r, std::uint32_t allyTeam, std::span<const std::uint8_t> cells)
{
	if (allyTeam >= teams.size())
		return;
	std::vector<std::uint8_t>& stored = teams[allyTeam].grid;
	if (stored.size() == cells.size() && std::equal(cells.begin(), cells.end(), stored.begin()))
		return;
	stored.assign(cells.begin(), cells.end());
	r.Track(TRACK_VIEW_GRID, allyTeam, cells);
}

void ViewTrack::Radar(FrameRecord& r, std::uint32_t allyTeam, std::span<const RadarErrorRecord> contacts)
{
	if (allyTeam >= teams.size())
		return;
	std::vector<RadarErrorRecord>& stored = teams[allyTeam].radar;
	if (SameRecords(stored, contacts))
		return;
	stored.assign(contacts.begin(), contacts.end());
	r.Track(TRACK_VIEW_RADAR, allyTeam, BytesOf(contacts));
}

DetailsTrack::DetailsTrack(std::uint32_t maxUnits)
	: units(maxUnits)
{
}

void DetailsTrack::Unit(FrameRecord& r, const DetailsAnswer& answer)
{
	if (answer.unitId >= units.size())
		return;
	const auto* raw = reinterpret_cast<const std::uint8_t*>(&answer);
	if (answer.unitDefId >= namesStored.size())
		namesStored.resize(answer.unitDefId + 1u, false);
	if (!namesStored[answer.unitDefId]) {
		namesStored[answer.unitDefId] = true;
		r.Track(TRACK_DEF_NAMES, answer.unitDefId, {raw + DETAILS_NAMES_FROM, raw + DETAILS_NAMES_END});
	}
	// the queue's records, then a factory's rally orders
	const std::uint32_t commands =
		std::min<std::uint32_t>(answer.commandsWritten + answer.rallyWritten, MAX_DETAIL_COMMANDS);
	bytes.assign(raw + DETAILS_FROM, raw + DETAILS_NAMES_FROM);
	const auto* list = reinterpret_cast<const std::uint8_t*>(answer.commands);
	bytes.insert(bytes.end(), list, list + commands * sizeof(CommandRecord));
	std::vector<std::uint8_t>& stored = units[answer.unitId];
	if (stored == bytes)
		return;
	stored = bytes;
	r.Track(TRACK_DETAILS, answer.unitId, bytes);
}

} // namespace Recorder
