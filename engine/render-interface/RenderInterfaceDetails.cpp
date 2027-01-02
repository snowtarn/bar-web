#include "RenderInterfaceDetails.h"
#include "RenderInterfaceBlock.h"
#include "RenderInterfaceCommands.h"

#include "SpringDefs.h"
#include "SpringUnits.h"

#include <span>

namespace RenderInterface {

namespace {

std::uint8_t FlagsOf(int unitId, const Spring::UnitDef& def)
{
	const Spring::UnitIsStunned stunned = Spring::GetUnitIsStunned(unitId);
	return (stunned.beingBuilt ? DETAILS_BEING_BUILT : 0) | (stunned.stunned ? DETAILS_STUNNED : 0) |
		(Spring::GetUnitIsCloaked(unitId) ? DETAILS_CLOAKED : 0) | (def.isFactory ? DETAILS_FACTORY : 0) |
		(def.isBuilder ? DETAILS_BUILDER : 0);
}

void FillCommands(int unitId, DetailsAnswer& answer)
{
	const OrderCounts counts = WriteOrders(unitId, std::span<CommandRecord>(answer.commands));
	answer.commandCount = counts.commandCount;
	answer.commandsWritten = counts.commandsWritten;
	answer.rallyCount = counts.rallyCount;
	answer.rallyWritten = counts.rallyWritten;
}

void FillBuildee(int unitId, DetailsAnswer& answer)
{
	const std::optional<int> buildee = Spring::GetUnitIsBuilding(unitId);
	answer.buildeeId = buildee ? static_cast<std::uint32_t>(*buildee) : NO_UNIT;
	if (!buildee)
		return;
	answer.buildeeDefId = static_cast<std::uint16_t>(Spring::GetUnitDefID(*buildee));
	answer.buildeeProgress = Spring::GetUnitHealth(*buildee).buildProgress;
}

void FillNames(const Spring::UnitDef& def, DetailsAnswer& answer)
{
	CopyString(answer.humanName, def.humanName);
	CopyString(answer.tooltip, def.tooltip);
	CopyString(answer.buildPic, def.buildPicName.empty() ? std::string() : "unitpics/" + def.buildPicName);
}

} // namespace

DetailsAnswer DetailsOf(std::uint32_t unitId, std::int32_t frame)
{
	DetailsAnswer answer{};
	answer.unitId = unitId;
	answer.frame = frame;
	answer.buildeeId = NO_UNIT;
	const int id = static_cast<int>(unitId);
	if (!Spring::ValidUnitID(id)) {
		answer.status = static_cast<std::uint32_t>(DetailsStatus::NoUnit);
		return answer;
	}
	const int defId = Spring::GetUnitDefID(id);
	const Spring::UnitDef def = Spring::GetUnitDef(defId);
	const Spring::UnitHealth health = Spring::GetUnitHealth(id);
	const Spring::UnitResources resources = Spring::GetUnitResources(id);
	answer.status = static_cast<std::uint32_t>(DetailsStatus::Ok);
	answer.unitDefId = static_cast<std::uint16_t>(defId);
	answer.team = static_cast<std::uint8_t>(Spring::GetUnitTeam(id));
	answer.flags = FlagsOf(id, def);
	answer.health = health.health;
	answer.maxHealth = health.maxHealth;
	answer.experience = Spring::GetUnitExperience(id);
	answer.buildProgress = health.buildProgress;
	answer.paralyzeDamage = health.paralyzeDamage;
	const Spring::UnitBars bars = Spring::GetUnitBars(id, frame);
	answer.shieldPercent = static_cast<std::uint32_t>(bars.shieldPercent);
	answer.reloadFrom = bars.reloadFrom;
	answer.reloadUntil = bars.reloadUntil;
	answer.resources[0] = resources.metalMake;
	answer.resources[1] = resources.metalUse;
	answer.resources[2] = resources.energyMake;
	answer.resources[3] = resources.energyUse;
	FillBuildee(id, answer);
	FillNames(def, answer);
	FillCommands(id, answer);
	return answer;
}

} // namespace RenderInterface
