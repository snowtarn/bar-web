// The render interface block (layout in generated/RenderInterfaceLayout.h): owns the
// memory and writes it with the sequence locks the layout prescribes. One writer
// thread (the simulation); any number of readers in other threads or processes.
// Engine-free, so it is unit-tested natively.
#pragma once

#include "generated/RenderInterfaceLayout.h"
#include "generated/RenderInterfaceRegions.h"

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#include <string>

namespace RenderInterface {

// What a frame wrote besides its unit records (statistics in its slot header).
struct FrameCounts {
	std::uint32_t piecesWritten = 0;
	std::uint32_t pieceUnitsWritten = 0;
	std::uint32_t projectilesWritten = 0;
};

// Copies a string into a fixed-size field, NUL-padded; returns false if it had to cut it.
bool CopyString(std::span<char> field, const std::string& value);

class Block {
public:
	explicit Block(const Dimensions& dims);

	std::span<const std::byte> Bytes() const { return {memory.get(), size}; }
	std::uint32_t Capacity() const { return header().frameSlotCapacity; }

	// Copies the heights in (heightmapWidth * heightmapHeight values), the map's
	// description, its light, ground and water, and marks the block
	// Running. Called once, before the first frame and after the tables' first contents.
	void PublishMap(std::span<const float> heights, const MapInfoRecord& map, const LightingRecord& lighting,
		const GroundRecord& ground = {}, const WaterRecord& water = {});

	// Says which frame is published next, before anything of it is written
	// (its events carry the epoch). If it does not follow the last one, a new
	// seek epoch begins with it; returns whether one did. The caller publishes
	// the playback status with the epoch before the frame (EndFrame).
	bool NextFrame(std::int32_t frame);
	std::uint32_t Epoch() const { return epoch; }
	std::uint32_t EpochPublish() const { return epochPublish; }

	// Writing one frame: the records of the slot readers are not reading; fill up
	// to Capacity() of them, then EndFrame with the count.
	std::span<UnitRecord> BeginFrame(std::int32_t frame);
	// The slot also records the event ring's count (EventRingHeader::written) as it is now.
	void EndFrame(std::uint32_t unitCount, const FrameCounts& counts = {});

	// The piece directory (one entry per unit id) and the record pool, in
	// place; PiecePool writes them with the sequence locks.
	std::span<PieceDirectoryEntry> PieceDirectory() const;
	std::span<PieceRecord> PiecePool() const;

	// The projectile table and the event ring, in place; ProjectileTable and
	// EventRing write them with their sequence locks.
	ProjectileTableHeader& ProjectileHeader() const;
	std::span<ProjectileRecord> ProjectileSlots() const;
	EventRingHeader& EventHeader() const;
	std::span<EventRecord> EventSlots() const;

	// The heights (heightmapWidth * heightmapHeight, row by row) and the
	// terrain log, in place; TerrainLog writes them under the log's sequence.
	std::uint32_t HeightmapWidth() const { return header().heightmapWidth; }
	std::uint32_t HeightmapHeight() const { return header().heightmapHeight; }
	std::span<float> Heights() const;
	TerrainLogHeader& TerrainHeader() const;
	std::span<TerrainChangeRecord> TerrainRecords() const;

	// The feature table, in place; FeatureTable writes it with the slots' sequence locks.
	FeatureTableHeader& FeatureHeader() const;
	std::span<FeatureRecord> FeatureSlots() const;

	// Publishes this frame's builders at work (at most the list's capacity;
	// returns how many were written).
	std::uint32_t PublishBuilders(std::int32_t frame, std::span<const BuilderRecord> builders);

	// The team states of a frame: written (and true returned) only if a
	// record differs from the one published, with the frame's wind.
	bool PublishTeamStates(std::int32_t frame, std::span<const TeamStateRecord> states, std::array<float, 3> wind = {});
	// The players: written only if a record differs; true if written.
	bool PublishPlayers(std::span<const PlayerRecord> players);

	// The renderer's view request, if it wrote a new, complete one.
	bool ReadNewViewRequest(ViewRequest& out);
	void PublishViewStatus(std::int32_t allyTeam, std::int32_t sinceFrame, std::uint32_t requestSequence);
	// The unit flags (a byte per unit id) of a frame: the bytes that differ are
	// stored; returns how many.
	std::uint32_t PublishUnitFlags(std::int32_t frame, std::int32_t allyTeam,
		std::span<const std::uint32_t> ids, std::span<const std::uint8_t> flags);
	// The grid (gridWidth * gridHeight cells): written only if a cell differs or
	// it is for another ally team; true if written.
	bool PublishGrid(std::int32_t frame, std::int32_t allyTeam, std::span<const std::uint8_t> cells);
	// The radar errors (at most maxUnits); returns how many were written.
	std::uint32_t PublishRadarErrors(std::int32_t frame, std::int32_t allyTeam,
		std::span<const RadarErrorRecord> errors);
	const ViewStatus& View() const;

	// The teams' running statistics of a frame: written (and true returned)
	// only if a record differs from the one published.
	bool PublishTeamStatistics(std::int32_t frame, std::span<const TeamStatisticsRecord> statistics);
	// Appends game events to the log (as many as it has room for; the rest
	// are counted as lost); returns how many were stored.
	std::uint32_t AppendGameEvents(std::span<const GameEventRecord> events);

	// The renderer's details request, if it wrote a new, complete one.
	bool ReadNewDetailsRequest(DetailsRequest& out);
	void PublishDetails(const DetailsAnswer& answer);

	// The renderer's orders request, if it wrote a new, complete one.
	bool ReadNewOrdersRequest(OrdersRequest& out);
	void PublishOrders(const OrdersAnswer& answer);

	// Changing a table: Begin* makes its sequence odd and gives its records,
	// End* makes it even again.
	std::span<UnitDefRecord> BeginUnitDefs();
	void EndUnitDefs() { EndTable(unitDefsOffset); }
	std::span<TeamRecord> BeginTeams();
	void EndTeams() { EndTable(teamsOffset); }
	std::span<const TeamRecord> Teams() const;
	std::span<WeaponDefRecord> BeginWeaponDefs();
	void EndWeaponDefs() { EndTable(header().weaponDefsOffset); }
	std::span<FeatureDefRecord> BeginFeatureDefs();
	void EndFeatureDefs() { EndTable(header().featureDefsOffset); }
	std::span<IconTypeRecord> BeginIconTypes();
	void EndIconTypes() { EndTable(header().iconTypesOffset); }
	std::span<SoundItemRecord> BeginSoundItems();
	void EndSoundItems() { EndTable(header().soundItemsOffset); }

	// The renderer's camera, if it wrote a new, complete one since the last call.
	bool ReadNewCamera(CameraRecord& out);
	// Publishes what was read, tagged with the frame, for the renderer to check.
	void EchoCamera(const CameraRecord& camera, std::int32_t frame);

	// The renderer's playback wish, if it wrote a new, complete one.
	bool ReadNewPlayback(PlaybackRequest& out);
	void PublishPlaybackStatus(const PlaybackStatus& status);

	// The path the renderer asks for, if it wrote a new, complete request.
	bool ReadNewAssetRequest(std::string& path, std::uint32_t& sequence);
	void PublishAssetResponse(const AssetResponse& response);
	// Whether the renderer says it copied the answer to request `sequence`.
	bool AssetReleased(std::uint32_t sequence) const;
	// Where `data` is, as an AssetResponse's dataOffset: bytes from the block's start.
	std::int64_t OffsetOf(const void* data) const;

private:
	Header& header() const;
	std::byte* at(std::uint32_t offset) const { return memory.get() + offset; }
	template <class T> T& record(std::uint32_t offset) const { return *reinterpret_cast<T*>(at(offset)); }
	FrameSlotHeader& slot(std::uint32_t index) const;
	template <class T> std::span<T> BeginTable(std::uint32_t offset);
	void EndTable(std::uint32_t offset);

	struct AlignedDelete {
		void operator()(std::byte* p) const;
	};

	std::size_t size;
	std::unique_ptr<std::byte[], AlignedDelete> memory;
	std::uint32_t unitDefsOffset;
	std::uint32_t teamsOffset;
	std::uint32_t writingSlot = 0;
	std::uint32_t epoch = 0;        // 0 until the first frame
	std::uint32_t epochPublish = 0;
	std::int64_t nextFrame = -1;    // the frame that would follow on (-1: none published yet)
	std::uint32_t lastCameraSequence = 0;
	std::uint32_t lastPlaybackSequence = 0;
	std::uint32_t lastAssetSequence = 0;
	std::uint32_t lastViewSequence = 0;
	std::uint32_t lastDetailsSequence = 0;
	std::uint32_t lastOrdersSequence = 0;
};

// The block's dimensions in the header that Block's constructor writes.
Header MakeHeader(const Dimensions& dims);

} // namespace RenderInterface
