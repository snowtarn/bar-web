#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceFeed.h"

using namespace RenderInterface;

namespace {

constexpr int TANK = 1;

// A world of two teams on one map with one kind of unit.
void World()
{
	StandIn::Reset();
	StandIn::UnitDef tank;
	tank.def.name = "armtank";
	StandIn::Get().unitDefs[TANK] = tank;
	StandIn::Get().teams[0].allyTeam = 0;
	StandIn::Get().teams[1].allyTeam = 1;
}

void AddUnit(int id, int team)
{
	StandIn::Unit& unit = StandIn::Get().units[id];
	unit.defId = TANK;
	unit.team = team;
	unit.allyTeam = team;
	unit.health = {50.0f, 100.0f, 0.0f, 0.0f, 1.0f};
}

// The published slot of a frame, from the block's bytes as a reader sees them.
const FrameSlotHeader* SlotOf(Feed& feed, int frame)
{
	const std::byte* bytes = feed.GetBlock().Bytes().data();
	const auto& header = *reinterpret_cast<const Header*>(bytes);
	for (std::uint32_t i = 0; i < header.frameSlotCapacity; ++i) {
		const auto* slot = reinterpret_cast<const FrameSlotHeader*>(bytes + header.frameSlotOffset + i * header.frameSlotBytes);
		if (slot->frame == frame && slot->sequence % 2 == 0)
			return slot;
	}
	return nullptr;
}

const UnitRecord& RecordAt(const FrameSlotHeader& slot, std::uint32_t index)
{
	const auto* bytes = reinterpret_cast<const std::byte*>(&slot) + slot.recordsOffset;
	return reinterpret_cast<const UnitRecord*>(bytes)[index];
}

void Frame(Feed& feed, int frame)
{
	StandIn::Get().frame = frame;
	feed.GetBlock().NextFrame(frame);
	feed.PublishFrame(frame, std::chrono::steady_clock::now());
}

} // namespace

TEST("a frame has a record for every live unit")
{
	World();
	AddUnit(3, 0);
	AddUnit(4, 1);
	Feed feed;
	feed.Allocate();
	Frame(feed, 1);
	const FrameSlotHeader* slot = SlotOf(feed, 1);
	CHECK(slot != nullptr);
	CHECK_EQ(slot->unitCount, 2u);
	CHECK_EQ(RecordAt(*slot, 0).id, 3u);
	CHECK_EQ(RecordAt(*slot, 1).team, 1);
}

TEST("a new unit's first record is flagged created")
{
	World();
	Feed feed;
	feed.Allocate();
	AddUnit(5, 0);
	feed.UnitCreated(5, false);
	Frame(feed, 1);
	CHECK(RecordAt(*SlotOf(feed, 1), 0).flags & FLAG_CREATED);
	Frame(feed, 2);
	CHECK(!(RecordAt(*SlotOf(feed, 2), 0).flags & FLAG_CREATED));
}

TEST("a deleted unit's last record comes after the live ones, flagged destroyed")
{
	World();
	AddUnit(3, 0);
	AddUnit(4, 0);
	Feed feed;
	feed.Allocate();
	feed.RenderUnitDestroyed(4);
	StandIn::Get().units.erase(4);
	Frame(feed, 1);
	const FrameSlotHeader* slot = SlotOf(feed, 1);
	CHECK_EQ(slot->unitCount, 2u);
	CHECK_EQ(RecordAt(*slot, 1).id, 4u);
	CHECK(RecordAt(*slot, 1).flags & FLAG_DESTROYED);
}

TEST("a paralysed unit is stunned, one carried by a transport is not")
{
	World();
	AddUnit(3, 0);
	AddUnit(4, 0);
	StandIn::Get().units[3].health.paralyzeDamage = 100.5f; // of a maximum of 100
	StandIn::Get().units[4].health.paralyzeDamage = 100.0f;
	StandIn::Get().units[4].stunned = {true, true, false}; // the engine's own, of a carried unit
	Feed feed;
	feed.Allocate();
	Frame(feed, 1);
	CHECK_EQ(RecordAt(*SlotOf(feed, 1), 0).flags, FLAG_STUNNED);
	CHECK_EQ(RecordAt(*SlotOf(feed, 1), 1).flags, 0);
}

TEST("a unit's record says from frame to frame whether it is cloaked")
{
	World();
	AddUnit(3, 0);
	StandIn::Get().units[3].cloaked = true;
	Feed feed;
	feed.Allocate();
	Frame(feed, 1);
	CHECK_EQ(RecordAt(*SlotOf(feed, 1), 0).flags, FLAG_CLOAKED);
	StandIn::Get().units[3].cloaked = false;
	Frame(feed, 2);
	CHECK_EQ(RecordAt(*SlotOf(feed, 2), 0).flags, 0);
}

TEST("the team states carry the wind of their frame")
{
	World();
	StandIn::Get().wind = {3.0f, 0.0f, -4.0f};
	Feed feed;
	feed.Allocate();
	Frame(feed, 1);
	const std::byte* bytes = feed.GetBlock().Bytes().data();
	const auto& header = *reinterpret_cast<const Header*>(bytes);
	const auto& states = *reinterpret_cast<const TeamStateHeader*>(bytes + header.teamStatesOffset);
	CHECK_EQ(states.frame, 1);
	CHECK_EQ(states.wind[0], 3.0f);
	CHECK_EQ(states.wind[2], -4.0f);
}

TEST("a unit being built carries its progress")
{
	World();
	AddUnit(3, 0);
	StandIn::Get().units[3].built = {true, 0.5f};
	Feed feed;
	feed.Allocate();
	Frame(feed, 1);
	const UnitRecord& record = RecordAt(*SlotOf(feed, 1), 0);
	CHECK(record.flags & FLAG_BEING_BUILT);
	CHECK_EQ(record.buildProgress, PackFraction(0.5f));
	CHECK_EQ(record.health, PackFraction(0.5f));
}
