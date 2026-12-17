// The render interface's reads of units' pieces, named after the Lua API: what the unit scripts set
// on each piece (Spring.UnitScript.GetPieceTranslation, GetPieceRotation, and the visibility
// Spring.UnitScript.SetPieceVisibility sets), never the model-space matrices the engine updates
// lazily, whose update would change synced state at a different time. Pieces are 0-based, in the
// model's order (Lua's are 1-based). Engine-free declarations; engine/recoil/spring/SpringPieces.cpp
// reads the engine. Safe to call from the engine's worker threads.
#pragma once

#include "SpringValues.h"

#include <cstddef>
#include <span>

namespace Spring {

// #Spring.GetUnitPieceList(unitID).
std::size_t GetUnitPieceCount(int unitID);

// One piece as its script left it: Spring.UnitScript.GetPieceTranslation, GetPieceRotation and
// the visibility SetPieceVisibility sets. blocked: no Lua counterpart (Lua blocked the script's
// animation of the piece; the values are the script's all the same).
struct PieceScript {
	Float3 translation;
	Float3 rotation;
	bool visible;
	bool blocked;
};
// Fills pieces with the unit's first pieces.size() pieces; fewer when it has fewer.
void GetUnitPieceScripts(int unitID, std::span<PieceScript> pieces);

// No Lua counterpart: the unit's pieces whose transform the script's values do not describe alone:
// the engine composes it with a baked one (models other than S3O) or scales it.
std::size_t GetUnitPiecesUnsupported(int unitID);

} // namespace Spring
