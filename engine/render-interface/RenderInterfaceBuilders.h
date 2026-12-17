// The builders at work in a frame, read through the spring/ layer (engine-free) after every
// simulation frame and published as the block's builder list: who builds,
// repairs, reclaims, resurrects, captures or terraforms what, and from which
// nano pieces. Reads only plain fields: the builder's targets, whether its
// script is in its build stance (needed for all but building), and the nano pieces its NanoPieceCache has
// learnt (never NanoPieceCache::GetNanoPiece, which asks the script and draws
// a synced random number).
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <vector>

namespace RenderInterface {

class Builders {
public:
	// A unit appears or goes; only builders (and factories) are kept, each once.
	// Looking only at them, not at every unit, halves the list's cost late in a
	// big game (034e: about 1,000 builders among 4,000 units).
	void Added(int unitId);
	void Removed(int unitId);

	// This frame's builders at work (the vector is reused).
	const std::vector<BuilderRecord>& Collect();

private:
	std::vector<int> units;               // the builders alive
	std::vector<std::uint32_t> indexById; // per unit id: its place in units + 1; 0: not there
	std::vector<BuilderRecord> records;
};

} // namespace RenderInterface
