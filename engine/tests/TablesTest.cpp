#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceTables.h"

#include <string>

using namespace RenderInterface;

namespace {

StandIn::UnitDef Tank()
{
	StandIn::UnitDef tank;
	tank.def.name = "armtank";
	tank.def.modelName = "objects3d/armtank.s3o";
	tank.def.iconType = "tank";
	tank.def.xsize = 3;
	tank.def.zsize = 4;
	tank.customParams = {{"techlevel", "2"}, {"iscommander", "1"}};
	return tank;
}

IconTypes NoIcons()
{
	return IconTypes({});
}

} // namespace

TEST("a unit definition's footprint is in elmos")
{
	StandIn::Reset();
	StandIn::Get().unitDefs[1] = Tank();
	UnitDefRecord records[2]{};
	FillUnitDefs(records, NoIcons());
	CHECK_EQ(records[1].footprintX, 24.0f);
	CHECK_EQ(records[1].footprintZ, 32.0f);
	CHECK_EQ(std::string(records[1].name), std::string("armtank"));
}

TEST("a unit definition's custom parameters give its tech level and commander flag")
{
	StandIn::Reset();
	StandIn::Get().unitDefs[1] = Tank();
	UnitDefRecord records[2]{};
	FillUnitDefs(records, NoIcons());
	CHECK_EQ(records[1].techLevel, 2u);
	CHECK(records[1].flags & DEF_COMMANDER);
}

TEST("a unit definition's model is filled in only once it is loaded")
{
	StandIn::Reset();
	StandIn::Get().unitDefs[1] = Tank();
	UnitDefRecord records[2]{};
	FillUnitDefs(records, NoIcons());
	CHECK(!(records[1].flags & DEF_MODEL_KNOWN));
	StandIn::Get().unitDefs[1].model = Spring::Model{20.0f, 15.0f, "armtank1.dds", "armtank2.dds"};
	FillUnitDefs(records, NoIcons());
	CHECK(records[1].flags & DEF_MODEL_KNOWN);
	CHECK_EQ(records[1].height, 20.0f);
	CHECK_EQ(std::string(records[1].textures[1]), std::string("armtank2.dds"));
}

TEST("a team is named after its AI, else its leader")
{
	StandIn::Reset();
	StandIn::Get().players[0].name = "Ann";
	StandIn::Get().teams[0].leader = 0;
	StandIn::Get().teams[1].aiName = "BARb";
	CHECK_EQ(std::string(TeamRecordOf(0).name), std::string("Ann"));
	CHECK_EQ(std::string(TeamRecordOf(1).name), std::string("BARb"));
	CHECK(TeamRecordOf(1).flags & TEAM_AI);
}

TEST("the Gaia team is named Gaia")
{
	StandIn::Reset();
	StandIn::Get().teams[2] = {};
	StandIn::Get().gaiaTeam = 2;
	CHECK_EQ(std::string(TeamRecordOf(2).name), std::string("Gaia"));
	CHECK(TeamRecordOf(2).flags & TEAM_GAIA);
}

TEST("a team without a leader or AI has no name")
{
	StandIn::Reset();
	StandIn::Get().teams[0] = {};
	CHECK_EQ(std::string(TeamRecordOf(0).name), std::string(""));
}

TEST("a map below the water line has water, unless the water is void")
{
	StandIn::Reset();
	StandIn::Get().groundExtremes = {-50.0f, 300.0f};
	CHECK(MakeMapInfo().flags & MAP_HAS_WATER);
	StandIn::Get().mapInfo.voidWater = true;
	CHECK(!(MakeMapInfo().flags & MAP_HAS_WATER));
	CHECK(MakeMapInfo().flags & MAP_VOID_WATER);
}
