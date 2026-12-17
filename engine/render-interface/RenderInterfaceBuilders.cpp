#include "RenderInterfaceBuilders.h"

#include "SpringDefs.h"
#include "SpringUnits.h"

#include <algorithm>

namespace RenderInterface {

namespace {

struct Work {
	BuildAction action;
	const Spring::WorkTarget* target = nullptr; // nullptr: a place
	std::uint8_t targetType = 0;                // BUILD_TARGET_*
	Spring::Float3 place{};
	float radius = 0.0f;
};

std::uint8_t TypeOf(const Spring::WorkTarget& target)
{
	return target.isUnit ? BUILD_TARGET_UNIT : BUILD_TARGET_FEATURE;
}

bool FindBuilderWork(const Spring::BuilderTargets& b, Work& work)
{
	if (b.build) {
		work = {b.build->beingBuilt ? BuildAction::Build : BuildAction::Repair, &*b.build, BUILD_TARGET_UNIT};
		return true;
	}
	// the engine builds without waiting for the script's build stance, but does the rest only in it
	if (!b.inBuildStance)
		return false;
	if (b.reclaim) {
		work = {BuildAction::Reclaim, &*b.reclaim, TypeOf(*b.reclaim)};
		return true;
	}
	if (b.resurrect) {
		work = {BuildAction::Resurrect, &*b.resurrect, BUILD_TARGET_FEATURE};
		return true;
	}
	if (b.capture) {
		work = {BuildAction::Capture, &*b.capture, BUILD_TARGET_UNIT};
		return true;
	}
	if (b.terraform) {
		work = {BuildAction::Terraform, nullptr, 0, b.terraform->center, b.terraform->radius};
		return true;
	}
	return false;
}

bool FindFactoryWork(const Spring::BuilderTargets& f, Work& work)
{
	if (!f.build)
		return false;
	work = {BuildAction::Build, &*f.build, BUILD_TARGET_UNIT};
	return true;
}

BuilderRecord RecordOf(int unitId, const Work& work)
{
	BuilderRecord r{};
	r.builderId = static_cast<std::uint32_t>(unitId);
	r.action = static_cast<std::uint8_t>(work.action);
	r.team = static_cast<std::uint8_t>(Spring::GetUnitTeam(unitId));
	std::fill(std::begin(r.nanoPieces), std::end(r.nanoPieces), NO_NANO_PIECE);
	for (const int piece: Spring::GetUnitNanoPieces(unitId)) {
		if (r.nanoPieceCount == MAX_NANO_PIECES)
			break;
		if (piece >= 0 && piece < NO_NANO_PIECE)
			r.nanoPieces[r.nanoPieceCount++] = static_cast<std::uint8_t>(piece);
	}
	const Spring::Float3 at = work.target != nullptr ? work.target->midPos : work.place;
	r.target[0] = at.x;
	r.target[1] = at.y;
	r.target[2] = at.z;
	r.targetRadius = work.target != nullptr ? work.target->radius : work.radius;
	r.targetId = work.target != nullptr ? static_cast<std::uint32_t>(work.target->id) : NO_TARGET;
	r.targetType = work.targetType;
	return r;
}

} // namespace

void Builders::Added(int unitId)
{
	if (!Spring::GetUnitDef(Spring::GetUnitDefID(unitId)).isBuilder)
		return;
	const auto id = static_cast<std::size_t>(unitId);
	if (id >= indexById.size())
		indexById.resize(std::max<std::size_t>(id + 1, static_cast<std::size_t>(Spring::GetMaxUnits())), 0);
	if (indexById[id] != 0)
		return;
	units.push_back(unitId);
	indexById[id] = static_cast<std::uint32_t>(units.size());
}

void Builders::Removed(int unitId)
{
	const auto id = static_cast<std::size_t>(unitId);
	if (id >= indexById.size() || indexById[id] == 0)
		return;
	const std::uint32_t at = indexById[id] - 1;
	const int last = units.back();
	units[at] = last;
	indexById[static_cast<std::size_t>(last)] = at + 1;
	units.pop_back();
	indexById[id] = 0;
}

const std::vector<BuilderRecord>& Builders::Collect()
{
	records.clear();
	for (const int unit: units) {
		const Spring::BuilderTargets targets = Spring::GetUnitBuilderTargets(unit);
		Work work{};
		if (targets.isFactory ? FindFactoryWork(targets, work) : FindBuilderWork(targets, work))
			records.push_back(RecordOf(unit, work));
	}
	return records;
}

} // namespace RenderInterface
