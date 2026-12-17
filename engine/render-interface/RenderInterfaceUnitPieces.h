// The units' pieces, read through the spring/ layer (engine-free) after every simulation frame
// and written into the block's piece pool (RenderInterfacePieces.h). Reads only
// what the unit scripts set on each piece (position, rotation, visibility),
// through accessors that compute nothing: never the lazily updated model-space
// matrices, whose update would change synced state at a different time. Each
// piece is compared with what it was when last quantised; only records that
// differ are written.
//
// Every unit is compared every frame: a change is published with the frame it was made in.
//
// The comparing is spread over the engine's worker threads (Spring::ForEachInParallel), which are
// idle while GameFramePost runs: each unit's entry and records are written by
// one task only, and new units get their records first, on the simulation
// thread (the pool's allocation is not shared between threads).
#pragma once

#include "RenderInterfacePieces.h"

#include <cstdint>
#include <vector>

#include "SpringPieces.h"

namespace RenderInterface {

// What one task (or all of them, summed) counted.
struct PieceCounts {
	std::uint32_t records = 0;       // written this frame
	std::uint32_t units = 0;         // entries written this frame
	std::uint64_t unitsCompared = 0;
	std::uint64_t piecesCompared = 0;
	std::uint32_t clamped = 0;       // records whose translation was out of range
	std::uint32_t blocked = 0;       // pieces whose script animation Lua blocked (written as the script left them)

	void Add(const PieceCounts& other);
};

// Bytes of piece data written per simulation frame, summarised at the end.
struct PieceStats {
	std::vector<std::uint32_t> bytesPerFrame;
	std::uint64_t fullBytesSum = 0; // what sending every piece of every unit would have cost
	std::uint32_t fullBytesMax = 0;
	std::uint32_t noRoom = 0;       // units the pool had no room for
	std::uint32_t unsupported = 0;  // pieces with a baked transform or a scale, which records do not carry
	std::uint64_t unitsLive = 0;
	PieceCounts counts;             // over all frames
	double trackSeconds = 0.0;      // giving new units their records
	double compareSeconds = 0.0;    // comparing and writing, wall time on the simulation thread
};

class UnitPieces {
public:
	explicit UnitPieces(Block& block);

	// A unit is new (it gets its records with the next frame) or gone (its
	// entry is emptied with the next frame).
	void Added(int unit);
	void Removed(int unit);
	// Writes the pieces of every unit that changed; returns (records, units) written.
	void Publish(int frame, std::uint32_t& records, std::uint32_t& units);
	void LogSummary() const;

private:
	// What the script set on a piece, as last quantised: compared bit for bit,
	// so that only pieces that changed are quantised again.
	struct Raw {
		float position[3];
		float rotation[3];
		std::uint32_t visible;
	};

	// One task's scratch and counts.
	struct Worker {
		std::vector<Spring::PieceScript> pieces; // the unit's, as its script left them
		std::vector<PieceChange> changes;
		std::vector<std::uint32_t> untracked; // units found without records: tracked with the next frame
		PieceCounts counts;
	};

	std::uint32_t EmptyRemoved();
	void TrackCreated(int frame);
	bool Track(int unit, int frame);
	void PublishUnit(int unit, int frame, Worker& worker);
	void Compare(const Spring::PieceScript& piece, std::uint32_t index, Raw& seen, const PieceRecord& current, Worker& worker) const;

	PiecePool pool;
	std::vector<Raw> raw;                 // by pool record
	std::vector<std::uint8_t> tracked;    // by unit id: 0 not yet, 1 in the pool, 2 no room
	std::vector<std::uint32_t> removed;   // ids to empty with the next frame
	std::vector<std::uint32_t> created;   // ids to give records with the next frame
	std::vector<Worker> workers;          // by thread number
	std::uint32_t trackedCount = 0;       // units with records in the pool
	PieceStats stats;
};

} // namespace RenderInterface
