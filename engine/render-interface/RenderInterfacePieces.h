// Unit pieces in the render interface: each unit's piece transforms,
// relative to the parent piece, quantised to a PieceRecord, kept in a pool in
// the block with a directory entry per unit id. Only records whose quantised
// value changed are written, under the unit's own sequence lock, so a reader
// that skipped frames compares the sequence and copies only units that changed.
// Engine-free, so it is unit-tested natively.
#pragma once

#include "RenderInterfaceBlock.h"

#include <cstdint>
#include <span>
#include <vector>

namespace RenderInterface {

// A piece's place relative to its parent, as the unit's script set it.
struct PieceTransform {
	float translation[3]; // elmos
	float rotation[3];    // radians about x, y, z (the engine's LocalModelPiece::rot)
	bool visible;
};

// Quantises a transform (translation clamped to the record's range, angles wrapped).
PieceRecord Quantise(const PieceTransform& transform);

bool SameRecord(const PieceRecord& a, const PieceRecord& b);

// One changed piece: its index in the unit's model and its new record.
struct PieceChange {
	std::uint32_t piece;
	PieceRecord record;
};

class PiecePool {
public:
	explicit PiecePool(Block& block);

	// Gives unit `id` room for `count` records (identity, visible), published at
	// `frame`. Returns false when the pool is full: the entry then has no pieces.
	bool Add(std::uint32_t id, std::uint16_t unitDefId, std::uint16_t count, std::int32_t frame);
	// Empties the unit's entry and frees its records for later units.
	void Remove(std::uint32_t id);

	// The unit's records as last written (empty if it has none), and the index of the first in the pool.
	std::span<const PieceRecord> Records(std::uint32_t id) const;
	std::uint32_t FirstRecord(std::uint32_t id) const { return entry(id).firstRecord; }
	// Writes the changed records under one sequence bump, tagged with `frame`.
	void Write(std::uint32_t id, std::int32_t frame, std::span<const PieceChange> changes);

	std::uint32_t RecordsInUse() const { return inUse; }

private:
	PieceDirectoryEntry& entry(std::uint32_t id) const;
	std::uint32_t Allocate(std::uint32_t count);
	void Free(std::uint32_t first, std::uint32_t count);

	std::span<PieceDirectoryEntry> directory;
	std::span<PieceRecord> pool;
	std::uint32_t next = 0;                          // first record never handed out
	std::vector<std::vector<std::uint32_t>> freed;   // by count: first records of freed ranges
	std::uint32_t inUse = 0;
};

} // namespace RenderInterface
