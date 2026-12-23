// The recorder's engine-free part: after each published frame, the bytes of the
// render interface block that a renderer copying the block would read, as
// patches (block offset, bytes). Applied in order to a zeroed buffer of the
// block's size, the patches of frames 0..n give a block that reads, for a
// renderer, exactly like the engine's after frame n.
//
// What one frame record holds (see docs/recorded-stream.md, "The raw recording"):
// - the first record: the header, the regions written once (the map, the
//   lighting, the ground, the view's status), the heightmap, the terrain log's
//   header, the tables and the whole feature table;
// - every record: the header's publishCount, the frame's slot (its header and
//   records), every table whose sequence changed, every region rewritten under
//   its own sequence that changed (builders, team states, players), the piece
//   entry and records of each unit in the frame whose entry's sequence changed,
//   the projectile table's header and every slot whose sequence changed, the
//   event ring's header and its new records, and the feature table's header and
//   the slots that the new Feature events name (all of them again if the ring
//   lost events), and the terrain log's header, its new records and the
//   heights of the rectangles they name, a patch per row;
// - after the patches, tracks (RecorderTracks.h): what the engine side writes
//   only on request (every ally team's view, every unit's details).
//
// Which regions are copied once or by their sequence, and which are tables, is
// generated from the interface's definition (generated/RecorderRegions.h).
// Only reads: the block is not changed.
#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

namespace Recorder {

constexpr std::uint32_t RAW_MAGIC = 0x57525242; // "BRRW"
constexpr std::uint32_t RAW_VERSION = 2;
constexpr std::uint32_t RAW_HEADER_BYTES = 32;
// What the block carries beside what its layout version always had, so that a reader can tell
// "no" from "not recorded". 1: units stunned and cloaked, weapons' damage and paralysers,
// explosions seen by all, the wind.
constexpr std::uint32_t RAW_ADDITIONS = 1;
constexpr std::uint32_t FRAME_HEADER_BYTES = 16;
constexpr std::uint32_t PATCH_HEADER_BYTES = 8;
constexpr std::uint32_t TRACK_HEADER_BYTES = 12;

// The raw file's header: magic, raw version, the block's interface version,
// its size, RAW_ADDITIONS, then reserved words (0).
std::vector<std::uint8_t> RawFileHeader(std::span<const std::byte> block);

// One frame's record being written: a 16-byte header (the record's bytes
// including this header, the frame, the patch count, the track count), then
// each patch as offset, length (multiples of 4) and its bytes, then each track
// entry as kind, key, length and its bytes (padded to 4).
class FrameRecord {
public:
	explicit FrameRecord(std::vector<std::uint8_t>& out);

	void Patch(std::uint32_t offset, std::span<const std::byte> bytes);
	void Track(std::uint32_t kind, std::uint32_t key, std::span<const std::uint8_t> bytes);
	// Writes the header's words; nothing may be added after it.
	void Finish(std::int32_t frame);

	std::uint32_t Patches() const { return patches; }
	std::uint32_t Tracks() const { return tracks; }

private:
	std::vector<std::uint8_t>& out;
	std::size_t start;
	std::uint32_t patches = 0;
	std::uint32_t tracks = 0;
};

class BlockDiff {
public:
	explicit BlockDiff(std::span<const std::byte> block);

	// Adds the patches of the frame published last; returns its frame number.
	std::int32_t Collect(FrameRecord& record);

	std::uint64_t Frames() const { return frames; }

private:
	std::uint32_t Word(std::uint32_t offset) const;
	void Patch(FrameRecord& r, std::uint32_t offset, std::uint32_t length) const;
	void FirstPatches(FrameRecord& r);
	void RegionPatches(FrameRecord& r);
	void TablePatches(FrameRecord& r);
	std::uint32_t TableBytes(std::uint32_t offset) const;
	void SlotPatches(FrameRecord& r, std::uint32_t& slot, std::uint32_t& unitCount);
	void PiecePatches(FrameRecord& r, std::uint32_t slot, std::uint32_t unitCount);
	void ProjectilePatches(FrameRecord& r);
	void EventPatches(FrameRecord& r, std::vector<std::uint32_t>& featureIds);
	void FeaturePatches(FrameRecord& r, const std::vector<std::uint32_t>& featureIds);
	void TerrainPatches(FrameRecord& r);

	std::span<const std::byte> block;
	std::uint64_t frames = 0;
	std::vector<std::uint32_t> tableSequences; // per TABLES entry
	std::vector<std::uint32_t> regionSequences; // per REGIONS entry
	std::vector<std::uint32_t> pieceSequences; // per unit id
	std::vector<std::uint32_t> projectileSequences; // per slot
	std::uint32_t projectileSlotsSeen = 0; // slotsInUse as last read
	std::uint32_t eventsRead = 0;
	std::uint32_t eventsLost = 0;
	std::uint32_t featureWrites = 0;
	std::vector<std::uint32_t> featureSequences; // per slot
	std::uint32_t terrainRead = 0; // the terrain log's written as last read
};

} // namespace Recorder
