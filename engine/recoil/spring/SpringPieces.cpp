// The engine side of spring/SpringPieces.h, next to the Lua functions in
// rts/Sim/Units/Scripts/LuaUnitScript.cpp.

#include "SpringPieces.h"

#include "Rendering/Models/3DModelPiece.hpp"
#include "Rendering/Models/LocalModel.hpp"
#include "Rendering/Models/LocalModelPiece.hpp"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitHandler.h"

#include <algorithm>

namespace Spring {

namespace {

const LocalModel& ModelOf(int unitID)
{
	return unitHandler.GetUnit(unitID)->localModel;
}

} // namespace

std::size_t GetUnitPieceCount(int unitID)
{
	return ModelOf(unitID).pieces.size();
}

void GetUnitPieceScripts(int unitID, std::span<PieceScript> pieces)
{
	const auto& model = ModelOf(unitID).pieces;
	const std::size_t count = std::min(pieces.size(), model.size());
	for (std::size_t i = 0; i < count; ++i) {
		const LocalModelPiece& piece = model[i];
		const float3& t = piece.GetPosition();
		const float3& r = piece.GetRotation();
		pieces[i] = {{t.x, t.y, t.z}, {r.x, r.y, r.z}, piece.GetScriptVisible(), piece.blockScriptAnims};
	}
}

std::size_t GetUnitPiecesUnsupported(int unitID)
{
	const auto& pieces = ModelOf(unitID).pieces;
	return static_cast<std::size_t>(std::count_if(pieces.begin(), pieces.end(), [](const LocalModelPiece& piece) {
		return piece.original->HasBackedTra() || piece.GetScaling() != 1.0f;
	}));
}

} // namespace Spring
