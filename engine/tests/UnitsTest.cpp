#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceBuilders.h"
#include "RenderInterfaceCommands.h"
#include "RenderInterfaceDetails.h"

#include <string>

using namespace RenderInterface;

namespace {

Spring::Command Move(float x)
{
	return {10, 0, {x, 0.0f, 5.0f}};
}

void Defs()
{
	StandIn::UnitDef con;
	con.def.name = "armcv";
	con.def.isBuilder = true;
	con.def.humanName = "Construction Vehicle";
	con.def.buildPicName = "armcv.dds";
	StandIn::Get().unitDefs[1] = con;
	StandIn::UnitDef lab = con;
	lab.def.isFactory = true;
	StandIn::Get().unitDefs[2] = lab;
	StandIn::Get().unitDefs[3] = {};
}

Spring::WorkTarget Target(int id, bool isUnit, bool beingBuilt)
{
	return {id, isUnit, beingBuilt, {1.0f, 2.0f, 3.0f}, 7.0f};
}

} // namespace

TEST("details of a unit that is not there")
{
	StandIn::Reset();
	CHECK_EQ(DetailsOf(5, 0).status, static_cast<std::uint32_t>(DetailsStatus::NoUnit));
	CHECK_EQ(DetailsOf(5, 0).buildeeId, NO_UNIT);
}

TEST("unit details carry shield, reload frames and paralyse damage")
{
	StandIn::Reset();
	Defs();
	auto& unit = StandIn::Get().units[1];
	unit.bars = {37, -40, 260};
	unit.health.paralyzeDamage = 90.0f;
	const DetailsAnswer answer = DetailsOf(1, 10);
	CHECK_EQ(answer.shieldPercent, 37u);
	CHECK_EQ(answer.reloadFrom, -40);
	CHECK_EQ(answer.reloadUntil, 260);
	CHECK_EQ(answer.paralyzeDamage, 90.0f);
}

TEST("details carry what the unit builds and its picture")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().units[1].building = 2;
	StandIn::Get().units[2].defId = 3;
	StandIn::Get().units[2].health.buildProgress = 0.25f;
	const DetailsAnswer answer = DetailsOf(1, 0);
	CHECK_EQ(answer.buildeeId, 2u);
	CHECK_EQ(answer.buildeeDefId, 3);
	CHECK_EQ(answer.buildeeProgress, 0.25f);
	CHECK_EQ(std::string(answer.buildPic), std::string("unitpics/armcv.dds"));
	CHECK(answer.flags & DETAILS_BUILDER);
}

TEST("a factory's orders are its build queue, then its rally orders")
{
	StandIn::Reset();
	Defs();
	StandIn::Unit& lab = StandIn::Get().units[4];
	lab.factoryQueue = std::vector<Spring::Command>{Move(1), Move(2)};
	lab.commands = {Move(9)};
	CommandRecord records[8]{};
	const OrderCounts counts = WriteOrders(4, records);
	CHECK_EQ(counts.commandCount, 2u);
	CHECK_EQ(counts.rallyCount, 1u);
	CHECK_EQ(records[0].params[0], 1.0f);
	CHECK_EQ(records[2].params[0], 9.0f);
}

TEST("a unit's orders are its own queue")
{
	StandIn::Reset();
	StandIn::Get().units[4].commands = {Move(3)};
	CommandRecord records[8]{};
	const OrderCounts counts = WriteOrders(4, records);
	CHECK_EQ(counts.commandCount, 1u);
	CHECK_EQ(counts.rallyCount, 0u);
	CHECK_EQ(records[0].paramCount, 3u);
}

TEST("no orders for a unit that is not there")
{
	StandIn::Reset();
	CommandRecord records[8]{};
	CHECK(!WriteOrdersOf(4, records));
}

TEST("a builder repairing a finished unit repairs it")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().units[1].targets.build = Target(2, true, false);
	Builders builders;
	builders.Added(1);
	const auto& records = builders.Collect();
	CHECK_EQ(records.size(), 1u);
	CHECK_EQ(records[0].action, static_cast<std::uint8_t>(BuildAction::Repair));
	CHECK_EQ(records[0].targetRadius, 7.0f);
}

TEST("a builder reclaims only in its build stance")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().units[1].targets.reclaim = Target(9, false, false);
	Builders builders;
	builders.Added(1);
	CHECK(builders.Collect().empty());
	StandIn::Get().units[1].targets.inBuildStance = true;
	CHECK_EQ(builders.Collect().at(0).targetType, BUILD_TARGET_FEATURE);
}

TEST("a terraforming builder works on a place")
{
	StandIn::Reset();
	Defs();
	StandIn::Unit& con = StandIn::Get().units[1];
	con.targets.inBuildStance = true;
	con.targets.terraform = Spring::Terraform{{4.0f, 5.0f, 6.0f}, 30.0f};
	Builders builders;
	builders.Added(1);
	const BuilderRecord record = builders.Collect().at(0);
	CHECK_EQ(record.targetId, NO_TARGET);
	CHECK_EQ(record.target[2], 6.0f);
	CHECK_EQ(record.targetRadius, 30.0f);
}

TEST("only nano pieces the record can hold are kept")
{
	StandIn::Reset();
	Defs();
	StandIn::Unit& lab = StandIn::Get().units[1];
	lab.defId = 2;
	lab.targets.isFactory = true;
	lab.targets.build = Target(2, true, true);
	lab.nanoPieces = {3, -1, 300, 4};
	Builders builders;
	builders.Added(1);
	const BuilderRecord record = builders.Collect().at(0);
	CHECK_EQ(record.nanoPieceCount, 2);
	CHECK_EQ(record.nanoPieces[1], 4);
}

TEST("units that build nothing are not builders")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().units[1].defId = 3;
	StandIn::Get().units[1].targets.build = Target(2, true, true);
	Builders builders;
	builders.Added(1);
	CHECK(builders.Collect().empty());
}

TEST("a removed builder leaves the list")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().units[1].targets.build = Target(5, true, true);
	StandIn::Get().units[2].targets.build = Target(6, true, true);
	Builders builders;
	builders.Added(1);
	builders.Added(2);
	builders.Removed(1);
	const auto& records = builders.Collect();
	CHECK_EQ(records.size(), 1u);
	CHECK_EQ(records[0].builderId, 2u);
}
