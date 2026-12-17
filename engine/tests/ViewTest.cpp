#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceView.h"

using namespace RenderInterface;

TEST("a radar contact out of sight carries its position error")
{
	StandIn::Reset();
	StandIn::Unit& unit = StandIn::Get().units[3];
	unit.losState[1] = Spring::LOS_INRADAR | Spring::LOS_PREVLOS;
	unit.positionError = {1.0f, 0.0f, -2.0f};
	const UnitView view = UnitViewOf(3, 1);
	CHECK_EQ(view.flags, static_cast<std::uint8_t>(VIEW_RADAR | VIEW_PREV_LOS));
	CHECK_EQ(view.error.id, 3u);
	CHECK_EQ(view.error.error[2], -2.0f);
}

TEST("a unit in sight has no position error")
{
	StandIn::Reset();
	StandIn::Unit& unit = StandIn::Get().units[3];
	unit.losState[0] = Spring::LOS_INLOS | Spring::LOS_INRADAR;
	unit.leavesGhost = true;
	const UnitView view = UnitViewOf(3, 0);
	CHECK_EQ(view.error.id, NO_UNIT);
	CHECK(view.flags & VIEW_LEAVES_GHOST);
}

TEST("only the unit's view bits of its line-of-sight state are kept")
{
	StandIn::Reset();
	StandIn::Get().units[3].losState[0] = 0xff00 | Spring::LOS_INLOS;
	CHECK_EQ(UnitViewOf(3, 0).flags, static_cast<std::uint8_t>(VIEW_LOS));
}

TEST("the grid's cell is a line-of-sight square")
{
	StandIn::Reset();
	Dimensions dims;
	SetGridDimensions(dims);
	CHECK_EQ(dims.gridWidth, 4u);
	CHECK_EQ(dims.gridCellSize, 8.0f);
}
