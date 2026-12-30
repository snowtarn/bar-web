#include "RecorderPieceDump.h"

#include "Rendering/Models/3DModelPiece.hpp"
#include "Rendering/Models/LocalModel.hpp"
#include "Rendering/Models/LocalModelPiece.hpp"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitDef.h"
#include "Sim/Units/UnitHandler.h"
#include "Sim/Units/UnitTypes/Builder.h"
#include "Sim/Weapons/Weapon.h"
#include "System/Config/ConfigHandler.h"
#include "System/EventClient.h"
#include "System/EventHandler.h"
#include "System/Log/ILog.h"
#include "System/Transform.hpp"

#include <algorithm>
#include <memory>
#include <sstream>

CONFIG(std::string, BarRecordPieceDump)
	.defaultValue("")
	.description("Recorder (bar-web), test tool: comma-separated frames; at each, log the engine's model-space "
		"piece transforms of the units aiming or building.");

namespace Recorder {

namespace {

constexpr std::size_t MAX_UNITS = 800; // per dump: keeps the log to a few MB
constexpr int EVENT_ORDER = 20002;     // after the exporter's and the recorder's clients

bool Aiming(const CUnit& unit)
{
	return std::any_of(unit.weapons.begin(), unit.weapons.end(), [](const CWeapon* w) { return w->HaveTarget(); });
}

// Tier 3 units (BAR's customParams.techlevel), aiming or not: the big walkers.
bool TierThree(const CUnit& unit)
{
	const auto& params = unit.unitDef->customParams;
	const auto level = params.find("techlevel");
	return level != params.end() && level->second == "3";
}

const CBuilder* Building(const CUnit& unit)
{
	// the classes CUnitHandler::NewUnit gives: factories are CFactory, other builders CBuilder
	if (!unit.unitDef->IsBuilderUnit() || unit.unitDef->IsFactoryUnit())
		return nullptr;
	const auto* builder = static_cast<const CBuilder*>(&unit);
	const bool busy = builder->curBuild != nullptr || builder->curReclaim != nullptr ||
		builder->curResurrect != nullptr || builder->curCapture != nullptr || builder->terraforming;
	return busy ? builder : nullptr;
}

void LogUnit(int frame, const CUnit& unit)
{
	LOG("[Recorder] pieceDump %d unit %d def %d %s pos %.4f %.4f %.4f speed %.4f pieces %zu", frame, unit.id,
		unit.unitDef->id, unit.unitDef->name.c_str(), unit.pos.x, unit.pos.y, unit.pos.z, unit.speed.Length(),
		unit.localModel.pieces.size());
}

void LogWeapons(int frame, const CUnit& unit)
{
	for (std::size_t w = 0; w < unit.weapons.size(); ++w) {
		const CWeapon& weapon = *unit.weapons[w];
		if (!weapon.HaveTarget())
			continue;
		const float3& target = weapon.GetCurrentTargetPos();
		LOG("[Recorder] pieceDumpWeapon %d unit %d weapon %zu aimFrom %d muzzle %d target %.4f %.4f %.4f "
			"muzzlePos %.4f %.4f %.4f wantedDir %.5f %.5f %.5f angleGood %d", frame, unit.id, w, weapon.aimFromPiece,
			weapon.muzzlePiece, target.x, target.y, target.z, weapon.weaponMuzzlePos.x, weapon.weaponMuzzlePos.y,
			weapon.weaponMuzzlePos.z, weapon.wantedDir.x, weapon.wantedDir.y, weapon.wantedDir.z, weapon.angleGood ? 1 : 0);
	}
}

void LogBuilder(int frame, const CBuilder& builder)
{
	const CSolidObject* target = builder.curBuild != nullptr ? static_cast<const CSolidObject*>(builder.curBuild)
		: builder.curReclaim != nullptr ? builder.curReclaim
		: builder.curResurrect != nullptr ? static_cast<const CSolidObject*>(builder.curResurrect)
		: builder.curCapture;
	const char* what = builder.curBuild != nullptr ? "build" : builder.curReclaim != nullptr ? "reclaim"
		: builder.curResurrect != nullptr ? "resurrect" : builder.curCapture != nullptr ? "capture" : "terraform";
	const float3 at = target != nullptr ? float3(target->midPos) : float3{};
	LOG("[Recorder] pieceDumpBuilder %d unit %d %s target %d at %.4f %.4f %.4f", frame, builder.id, what,
		target != nullptr ? target->id : -1, at.x, at.y, at.z);
}

// The engine's transform of every piece, composed again from the script's values
// (what LocalModelPiece::UpdateChildTransformRec computes, without touching it).
void LogPieces(int frame, const CUnit& unit)
{
	const auto& pieces = unit.localModel.pieces;
	std::vector<Transform> model(pieces.size());
	for (std::size_t i = 0; i < pieces.size(); ++i) {
		const LocalModelPiece& piece = pieces[i];
		const Transform local = piece.CalcPieceSpaceTransformOrig(piece.GetPosition(), piece.GetRotation(), piece.GetScaling());
		const LocalModelPiece* parent = piece.parent;
		const std::size_t p = parent != nullptr ? static_cast<std::size_t>(parent - pieces.data()) : i;
		model[i] = parent != nullptr && p < i ? model[p] * local : local;
		const Transform& m = model[i];
		const float3& pos = piece.GetPosition();
		const float3& rot = piece.GetRotation();
		LOG("[Recorder] pieceDumpPiece %d unit %d piece %zu %s parent %d visible %d pos %.6g %.6g %.6g "
			"rot %.8g %.8g %.8g q %.7f %.7f %.7f %.7f t %.5f %.5f %.5f", frame, unit.id, i,
			piece.original->name.c_str(), parent != nullptr ? static_cast<int>(p) : -1, piece.GetScriptVisible() ? 1 : 0,
			pos.x, pos.y, pos.z, rot.x, rot.y, rot.z, m.r.x, m.r.y, m.r.z, m.r.r, m.t.x, m.t.y, m.t.z);
	}
}

void Dump(int frame)
{
	std::size_t dumped = 0;
	for (const CUnit* unit: unitHandler.GetActiveUnits()) {
		const CBuilder* builder = Building(*unit);
		if (dumped == MAX_UNITS || (!Aiming(*unit) && builder == nullptr && !TierThree(*unit)))
			continue;
		++dumped;
		LogUnit(frame, *unit);
		LogWeapons(frame, *unit);
		if (builder != nullptr)
			LogBuilder(frame, *builder);
		LogPieces(frame, *unit);
	}
	LOG("[Recorder] pieceDump %d done: %zu units of %zu", frame, dumped, unitHandler.GetActiveUnits().size());
}

// Dumps after each frame the setting names (GameFramePost: the frame's scripts have run).
class PieceDumpClient : public CEventClient {
public:
	explicit PieceDumpClient(std::vector<int> frames)
		: CEventClient("[RecorderPieceDump]", EVENT_ORDER, false)
		, frames(std::move(frames))
	{
		eventHandler.AddClient(this);
	}

	bool WantsEvent(const std::string& eventName) override { return eventName == "GameFramePost"; }
	bool GetFullRead() const override { return true; }
	int GetReadAllyTeam() const override { return AllAccessTeam; }

	void GameFramePost(int frame) override
	{
		if (std::binary_search(frames.begin(), frames.end(), frame))
			Dump(frame);
	}

private:
	std::vector<int> frames; // ascending
};

std::unique_ptr<PieceDumpClient> pieceDump;

} // namespace

std::vector<int> ParseFrames(const std::string& text)
{
	std::vector<int> out;
	std::stringstream stream(text);
	std::string item;
	while (std::getline(stream, item, ',')) {
		if (item.empty() || item.find_first_not_of("0123456789") != std::string::npos)
			continue;
		out.push_back(std::stoi(item));
	}
	std::sort(out.begin(), out.end());
	return out;
}

void StartPieceDump()
{
	std::vector<int> frames = ParseFrames(configHandler->GetString("BarRecordPieceDump"));
	if (frames.empty())
		return;
	LOG("[Recorder] piece dump at %zu frames", frames.size());
	pieceDump = std::make_unique<PieceDumpClient>(std::move(frames));
}

void StopPieceDump()
{
	pieceDump.reset();
}

} // namespace Recorder
