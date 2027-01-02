// The engine side of spring/SpringUnits.h, next to the Lua functions in rts/Lua/LuaSyncedRead.cpp.

#include "SpringUnits.h"

#include "Sim/Features/Feature.h"
#include "Sim/Misc/NanoPieceCache.h"
#include "Sim/Units/CommandAI/Command.h"
#include "Sim/Units/CommandAI/CommandAI.h"
#include "Sim/Units/CommandAI/FactoryCAI.h"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitDef.h"
#include "Sim/Units/UnitHandler.h"
#include "Sim/Units/UnitTypes/Builder.h"
#include "Sim/Units/UnitTypes/Factory.h"
#include "Sim/Weapons/PlasmaRepulser.h"
#include "Sim/Weapons/WeaponDef.h"

#include <algorithm>

namespace Spring {

namespace {

const CUnit& UnitOf(int unitID)
{
	return *unitHandler.GetUnit(unitID);
}

Float3 Of(const float3& v)
{
	return {v.x, v.y, v.z};
}

std::vector<Command> CommandsOf(const CCommandQueue& queue, int count)
{
	std::vector<Command> commands;
	for (auto it = queue.begin(); it != queue.end() && static_cast<int>(commands.size()) < count; ++it) {
		Command command{it->GetID(), it->GetOpts(), {}};
		for (unsigned int i = 0; i < it->GetNumParams(); ++i)
			command.params.push_back(it->GetParam(i));
		commands.push_back(std::move(command));
	}
	return commands;
}

const CFactoryCAI* FactoryAIOf(const CUnit& unit)
{
	return dynamic_cast<const CFactoryCAI*>(unit.commandAI);
}

// The unit's own queue, or a factory's rally orders (as Spring.GetUnitCommands chooses).
const CCommandQueue* UnitQueueOf(const CUnit& unit)
{
	if (unit.commandAI == nullptr)
		return nullptr;
	const CFactoryCAI* factory = FactoryAIOf(unit);
	return factory != nullptr ? &factory->newUnitCommands : &unit.commandAI->commandQue;
}

// A factory's build queue (Spring.GetFactoryCommands).
const CCommandQueue* FactoryQueueOf(const CUnit& unit)
{
	const CFactoryCAI* factory = unit.commandAI != nullptr ? FactoryAIOf(unit) : nullptr;
	return factory != nullptr ? &factory->commandQue : nullptr;
}

WorkTarget TargetOf(const CSolidObject& object, bool isUnit, bool beingBuilt)
{
	return {object.id, isUnit, beingBuilt, Of(object.midPos), object.radius};
}

void FillBuilder(const CBuilder& b, BuilderTargets& targets)
{
	targets.inBuildStance = b.inBuildStance;
	if (b.curBuild != nullptr)
		targets.build = TargetOf(*b.curBuild, true, b.curBuild->beingBuilt);
	if (b.curReclaim != nullptr)
		targets.reclaim = TargetOf(*b.curReclaim, b.reclaimingUnit, false);
	if (b.curResurrect != nullptr)
		targets.resurrect = TargetOf(*b.curResurrect, false, false);
	if (b.curCapture != nullptr)
		targets.capture = TargetOf(*b.curCapture, true, false);
	if (b.terraforming || b.helpTerraform != nullptr) {
		const CBuilder& t = b.helpTerraform != nullptr ? *b.helpTerraform : b;
		targets.terraform = Terraform{Of(t.terraformCenter), t.terraformRadius};
	}
}

void FillFactory(const CFactory& f, BuilderTargets& targets)
{
	targets.isFactory = true;
	if (f.curBuild != nullptr)
		targets.build = TargetOf(*f.curBuild, true, f.curBuild->beingBuilt);
}

} // namespace

std::vector<int> GetAllUnits()
{
	std::vector<int> ids;
	ids.reserve(unitHandler.GetActiveUnits().size());
	for (const CUnit* unit: unitHandler.GetActiveUnits())
		ids.push_back(unit->id);
	return ids;
}

bool ValidUnitID(int unitID)
{
	return unitID >= 0 && unitHandler.GetUnit(unitID) != nullptr;
}

int GetUnitDefID(int unitID)
{
	return UnitOf(unitID).unitDef->id;
}

int GetUnitTeam(int unitID)
{
	return UnitOf(unitID).team;
}

Float3 GetUnitPosition(int unitID)
{
	const float3& pos = unitHandler.GetUnit(unitID)->pos;
	return {pos.x, pos.y, pos.z};
}

int GetUnitAllyTeam(int unitID)
{
	return UnitOf(unitID).allyteam;
}

UnitVectors GetUnitVectors(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	return {Of(unit.frontdir), Of(unit.updir), Of(unit.rightdir)};
}

UnitIsBeingBuilt GetUnitIsBeingBuilt(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	return {unit.beingBuilt, unit.buildProgress};
}

bool GetUnitIsActive(int unitID)
{
	return unitHandler.GetUnit(unitID)->activated;
}

UnitHealth GetUnitHealth(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	return {unit.health, unit.maxHealth, unit.paralyzeDamage, unit.captureProgress, unit.buildProgress};
}

UnitBars GetUnitBars(int unitID, int frame)
{
	const CUnit& unit = UnitOf(unitID);
	UnitBars bars;
	const auto* shield = static_cast<const CPlasmaRepulser*>(unit.shieldWeapon);
	if (shield != nullptr && shield->IsEnabled() && shield->weaponDef->shieldPower > 1.0f) {
		const float percent = 100.0f * shield->GetCurPower() / shield->weaponDef->shieldPower;
		bars.shieldPercent = static_cast<int>(std::clamp(percent, 0.0f, 100.0f));
	}

	// Match luaui-unit-bars.mjs: select by definition, time the actual weapon.
	float slowest = 5.0f;
	for (const CWeapon* weapon: unit.weapons) {
		if (weapon->weaponDef->reload <= slowest)
			continue;
		slowest = weapon->weaponDef->reload;
		bars.reloadUntil = weapon->reloadStatus > frame ? weapon->reloadStatus : 0;
		bars.reloadFrom = bars.reloadUntil != 0 ? bars.reloadUntil - weapon->reloadTime : 0;
	}
	return bars;
}

float GetUnitExperience(int unitID)
{
	return UnitOf(unitID).experience;
}

UnitResources GetUnitResources(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	return {unit.resourcesMake.metal, unit.resourcesUse.metal, unit.resourcesMake.energy, unit.resourcesUse.energy};
}

std::optional<int> GetUnitIsBuilding(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	if (const auto* factory = dynamic_cast<const CFactory*>(&unit); factory != nullptr && factory->curBuild != nullptr)
		return factory->curBuild->id;
	if (const auto* builder = dynamic_cast<const CBuilder*>(&unit); builder != nullptr && builder->curBuild != nullptr)
		return builder->curBuild->id;
	return std::nullopt;
}

UnitIsStunned GetUnitIsStunned(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	return {unit.IsStunned() || unit.beingBuilt, unit.IsStunned(), unit.beingBuilt};
}

bool GetUnitIsCloaked(int unitID)
{
	return UnitOf(unitID).isCloaked;
}

std::vector<Command> GetUnitCommands(int unitID, int count)
{
	const CCommandQueue* queue = UnitQueueOf(UnitOf(unitID));
	return queue != nullptr ? CommandsOf(*queue, count) : std::vector<Command>{};
}

int GetUnitCommandCount(int unitID)
{
	const CCommandQueue* queue = UnitQueueOf(UnitOf(unitID));
	return queue != nullptr ? static_cast<int>(queue->size()) : 0;
}

std::vector<Command> GetFactoryCommands(int unitID, int count)
{
	const CCommandQueue* queue = FactoryQueueOf(UnitOf(unitID));
	return queue != nullptr ? CommandsOf(*queue, count) : std::vector<Command>{};
}

std::optional<int> GetFactoryCommandCount(int unitID)
{
	const CCommandQueue* queue = FactoryQueueOf(UnitOf(unitID));
	return queue != nullptr ? std::optional<int>(static_cast<int>(queue->size())) : std::nullopt;
}

BuilderTargets GetUnitBuilderTargets(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	BuilderTargets targets{};
	// the classes CUnitHandler::NewUnit gives: factories are CFactory, other builders CBuilder
	if (unit.unitDef->IsFactoryUnit())
		FillFactory(static_cast<const CFactory&>(unit), targets);
	else if (unit.unitDef->IsBuilderUnit())
		FillBuilder(static_cast<const CBuilder&>(unit), targets);
	return targets;
}

std::vector<int> GetUnitNanoPieces(int unitID)
{
	const CUnit& unit = UnitOf(unitID);
	if (unit.unitDef->IsFactoryUnit())
		return static_cast<const CFactory&>(unit).GetNanoPieceCache().GetNanoPieces();
	if (unit.unitDef->IsBuilderUnit())
		return static_cast<const CBuilder&>(unit).GetNanoPieceCache().GetNanoPieces();
	return {};
}

int GetMaxUnits()
{
	return static_cast<int>(unitHandler.MaxUnits());
}

} // namespace Spring
