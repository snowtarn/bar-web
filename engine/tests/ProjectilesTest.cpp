#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceProjectiles.h"

using namespace RenderInterface;

namespace {

Dimensions Dims()
{
	Dimensions dims;
	dims.weaponDefCount = 2;
	dims.projectileCapacity = 64;
	dims.eventCapacity = 256;
	return dims;
}

void Weapons()
{
	Spring::WeaponDef cannon{};
	cannon.name = "cannon";
	cannon.type = "Cannon";
	cannon.damages = {0.0f, 0.0f};
	Spring::WeaponDef laser{};
	laser.name = "laser";
	laser.type = "BeamLaser";
	laser.thickness = 3.0f;
	laser.damages = {10.0f};
	StandIn::Get().weaponDefs = {cannon, laser};
}

Spring::ProjectileState Shell(std::uint32_t owner)
{
	return {true, false, false, 0, owner, 1, 1, {0.0f, 10.0f, 0.0f}, {1.0f, 0.0f, 0.0f}, -0.12f};
}

const EventRecord& EventAt(const Block& block, std::uint32_t index)
{
	const auto* ring = reinterpret_cast<const std::byte*>(&block.EventHeader());
	return reinterpret_cast<const EventRecord*>(ring + block.EventHeader().recordsOffset)[index];
}

} // namespace

TEST("a cannon shell's first keyframe falls by its gravity")
{
	StandIn::Reset();
	Weapons();
	StandIn::Get().projectiles[5] = Shell(7);
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Created(5, 0);
	const ShotsWritten written = projectiles.Publish(0);
	CHECK_EQ(written.slots, 1u);
	CHECK_EQ(written.events, 1u); // the shot
	const ProjectileRecord& record = ProjectileTable(block).Slot(0);
	CHECK_EQ(record.acceleration[1], -0.12f);
	CHECK_EQ(record.ownerId, 7u);
	CHECK_EQ(record.kind, static_cast<std::uint8_t>(ShotKind::Cannon));
}

TEST("a beam is an event and is not tracked")
{
	StandIn::Reset();
	Weapons();
	Spring::ProjectileState beam = Shell(7);
	beam.weaponDefID = 1;
	beam.hitscan = true;
	StandIn::Get().projectiles[6] = beam;
	StandIn::Get().beams[6] = {{0, 0, 0}, {50, 0, 0}, 3};
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Created(6, 0);
	const ShotsWritten written = projectiles.Publish(0);
	CHECK_EQ(written.slots, 0u);
	CHECK_EQ(written.events, 1u);
}

TEST("the pellets of one shot are one fired event")
{
	StandIn::Reset();
	Weapons();
	StandIn::Get().projectiles[5] = Shell(7);
	StandIn::Get().projectiles[6] = Shell(7);
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Created(5, 0);
	projectiles.Created(6, 0);
	CHECK_EQ(projectiles.Publish(0).events, 1u);
}

TEST("a shot without an owner fires no event")
{
	StandIn::Reset();
	Weapons();
	StandIn::Get().projectiles[5] = Shell(NO_UNIT);
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Created(5, 0);
	CHECK_EQ(projectiles.Publish(0).events, 0u);
}

TEST("a destroyed projectile's slot is emptied in the next frame")
{
	StandIn::Reset();
	Weapons();
	StandIn::Get().projectiles[5] = Shell(7);
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Created(5, 0);
	projectiles.Publish(0);
	StandIn::Get().projectiles.erase(5);
	projectiles.Destroyed(5);
	CHECK_EQ(projectiles.Publish(1).slots, 1u);
}

TEST("a shell that left its prediction gets a new keyframe")
{
	StandIn::Reset();
	Weapons();
	StandIn::Get().projectiles[5] = Shell(7);
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Created(5, 0);
	projectiles.Publish(0);
	StandIn::Get().projectiles[5].position = {30.0f, 10.0f, 0.0f}; // far from x 1 at frame 1
	CHECK_EQ(projectiles.Publish(1).slots, 1u);
	CHECK_EQ(ProjectileTable(block).Slot(0).position[0], 30.0f);
}

TEST("an explosion without a weapon is debris")
{
	StandIn::Reset();
	Weapons();
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Exploded({-1, {1, 2, 3}, 40.0f, false, std::nullopt, 0, false}, 0);
	CHECK_EQ(projectiles.Publish(0).events, 1u);
}

TEST("an explosion that every player sees is flagged")
{
	StandIn::Reset();
	Weapons();
	Block block(Dims());
	Projectiles projectiles(block);
	projectiles.Exploded({0, {1, 2, 3}, 40.0f, false, std::nullopt, 0, true}, 0);
	projectiles.Exploded({0, {1, 2, 3}, 40.0f, false, std::nullopt, 0, false}, 0);
	projectiles.Publish(0);
	CHECK_EQ(EventAt(block, 0).flags, EXPLOSION_EVENT_SEEN_BY_ALL);
	CHECK_EQ(EventAt(block, 1).flags, 0);
}

TEST("a weapon carries its highest damage and whether it paralyses")
{
	StandIn::Reset();
	Weapons();
	StandIn::Get().weaponDefs[1].damages = {10.0f, 250.0f, 3.0f};
	StandIn::Get().weaponDefs[1].paralyzer = true;
	WeaponDefRecord records[2]{};
	FillWeaponDefs(records);
	CHECK_EQ(records[1].damage, 250.0f);
	CHECK(records[1].flags & WEAPON_PARALYSER);
	CHECK_EQ(records[0].damage, 0.0f);
	CHECK(!(records[0].flags & WEAPON_PARALYSER));
}

TEST("a harmless weapon is flagged")
{
	StandIn::Reset();
	Weapons();
	WeaponDefRecord records[2]{};
	FillWeaponDefs(records);
	CHECK(records[0].flags & WEAPON_HARMLESS);
	CHECK(!(records[1].flags & WEAPON_HARMLESS));
	CHECK_EQ(records[1].kind, static_cast<std::uint32_t>(ShotKind::Beam));
}
