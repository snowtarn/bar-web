#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceProjectiles.h"
#include "RenderInterfaceSounds.h"

using namespace RenderInterface;

namespace {

constexpr int UNIT = 3;
constexpr int TANK = 1;

Dimensions Dims()
{
	Dimensions dims;
	dims.eventCapacity = 64;
	return dims;
}

// A tank whose definition says "tankselect" and whose BAR effects add "tankon" for switching on;
// a cannon that hits with "boom" on land and "splash" in water.
void World()
{
	StandIn::Reset();
	StandIn::Get().files = {"sounds/tankselect.wav", "sounds/tankon.wav", "sounds/boom.wav", "sounds/splash.wav"};
	StandIn::Get().unitDefs[TANK].sounds = {{{"tankselect", 1.0f}}};
	StandIn::Get().unitSoundEffects[TANK].activate = {"tankon"};
	StandIn::Get().unitSoundEffects[TANK].deactivate = {"tankon"};
	Spring::WeaponDef cannon{};
	cannon.type = "Cannon";
	StandIn::Get().weaponDefs = {cannon};
	StandIn::Get().weaponSounds[0].hitSound = {{"boom", 1.0f}, {"splash", 0.5f}};
	StandIn::Get().units[UNIT].defId = TANK;
}

struct Fixture {
	Block block{Dims()};
	Projectiles shots{block};
	Sounds sounds{ReadDefinitionSounds(), shots};

	std::uint32_t Events(std::int32_t frame) { return shots.Publish(frame).events; }
};

Spring::Explosion Hit(bool wet)
{
	return {0, {1, 2, 3}, 8.0f, wet, std::nullopt, 0, false};
}

} // namespace

TEST("an explosion plays its weapon's hit sound")
{
	World();
	Fixture f;
	f.sounds.Exploded(Hit(false), 0);
	CHECK_EQ(f.Events(0), 1u); // its sound (the projectiles reader writes the explosion)
}

TEST("a wet explosion plays the wet hit sound")
{
	World();
	Fixture f;
	f.sounds.Exploded(Hit(true), 0);
	CHECK_EQ(f.Events(0), 1u);
}

TEST("a wet explosion of a weapon without a wet hit sound plays none")
{
	World();
	StandIn::Get().weaponSounds[0].hitSound = {{"boom", 1.0f}};
	Fixture f;
	f.sounds.Exploded(Hit(true), 0);
	CHECK_EQ(f.Events(0), 0u); // the engine's empty sound
}

TEST("a played set's sound becomes a sound event")
{
	World();
	Fixture f;
	f.sounds.Played(Spring::SoundChannel::General, {{"tankselect", 1.0f}}, {0, 0, 0}, Spring::SoundSource{UNIT, 0});
	CHECK_EQ(f.Events(0), 1u);
}

TEST("a silent or unknown sound is not an event")
{
	World();
	Fixture f;
	f.sounds.Played(Spring::SoundChannel::Battle, {{"tankselect", 0.0f}}, {0, 0, 0}, std::nullopt);
	f.sounds.Played(Spring::SoundChannel::Battle, {{"nosuchsound", 1.0f}}, {0, 0, 0}, std::nullopt);
	CHECK_EQ(f.Events(0), 0u);
}

TEST("a finished unit with on and off sounds plays one when switched on")
{
	World();
	Fixture f;
	f.sounds.UnitFinished(UNIT, 0);
	f.Events(0);
	StandIn::Get().units[UNIT].active = true;
	f.sounds.PollActivation(1);
	CHECK_EQ(f.Events(1), 1u);
	f.sounds.PollActivation(2);
	CHECK_EQ(f.Events(2), 0u);
}

TEST("a destroyed unit is no longer watched")
{
	World();
	Fixture f;
	f.sounds.UnitFinished(UNIT, 0);
	f.sounds.UnitDestroyed(UNIT);
	StandIn::Get().units[UNIT].active = true;
	f.sounds.PollActivation(1);
	CHECK_EQ(f.Events(1), 0u);
}
