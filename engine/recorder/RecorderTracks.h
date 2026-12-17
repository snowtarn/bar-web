// What the engine side writes only on request (one ally team's view, one
// unit's details), recorded for every ally team and every unit, as track
// entries after a frame's patches (RecorderBlockDiff.h). Each entry is stored
// only when it differs from the last one stored for its key.
// Engine-free: the values are handed in by RecorderOnRequest.cpp.
//
// Track entries (kind, key, bytes):
//   TRACK_VIEW_FLAGS  ally team  (unit id, flags) pairs of u32: the units whose view flags changed
//   TRACK_VIEW_GRID   ally team  the line-of-sight grid's cells (made every VIEW_GRID_FRAMES)
//   TRACK_VIEW_RADAR  ally team  the radar contacts' RadarErrorRecords, when the list changed
//   TRACK_DETAILS     unit id    a DetailsAnswer's bytes [DETAILS_FROM, DETAILS_NAMES_FROM), its commands and rally orders
//   TRACK_DEF_NAMES   unit def   a DetailsAnswer's names [DETAILS_NAMES_FROM, DETAILS_NAMES_END), once per definition
// (prefixed: the render interface's VIEW_* flag bits are in scope beside them)
#pragma once

#include "RecorderBlockDiff.h"

#include "generated/RenderInterfaceLayout.h"

#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

namespace Recorder {

enum TrackKind : std::uint32_t {
	TRACK_VIEW_FLAGS = 1,
	TRACK_VIEW_GRID = 2,
	TRACK_VIEW_RADAR = 3,
	TRACK_DETAILS = 4,
	TRACK_DEF_NAMES = 5,
};

constexpr std::size_t DETAILS_FROM = offsetof(RenderInterface::DetailsAnswer, status);
constexpr std::size_t DETAILS_NAMES_FROM = offsetof(RenderInterface::DetailsAnswer, humanName);
constexpr std::size_t DETAILS_NAMES_END = offsetof(RenderInterface::DetailsAnswer, reserved2);
constexpr int DETAILS_FRAMES = 10; // every unit's details are taken this often (as a renderer asking gets them)

class ViewTrack {
public:
	ViewTrack(std::uint32_t maxUnits, std::uint32_t allyTeams);

	void Flags(FrameRecord& r, std::uint32_t allyTeam, std::span<const std::uint32_t> ids,
		std::span<const std::uint8_t> flags);
	void Grid(FrameRecord& r, std::uint32_t allyTeam, std::span<const std::uint8_t> cells);
	void Radar(FrameRecord& r, std::uint32_t allyTeam, std::span<const RenderInterface::RadarErrorRecord> contacts);

private:
	struct Team {
		std::vector<std::uint8_t> flags; // per unit id, as last stored
		std::vector<std::uint8_t> grid;
		std::vector<RenderInterface::RadarErrorRecord> radar;
	};
	std::vector<Team> teams;
	std::vector<std::uint32_t> changed; // scratch: (id, flags) pairs
};

class DetailsTrack {
public:
	explicit DetailsTrack(std::uint32_t maxUnits);

	void Unit(FrameRecord& r, const RenderInterface::DetailsAnswer& answer);

private:
	std::vector<std::vector<std::uint8_t>> units; // per unit id, its last stored bytes
	std::vector<bool> namesStored; // per unit definition id
	std::vector<std::uint8_t> bytes; // scratch
};

} // namespace Recorder
