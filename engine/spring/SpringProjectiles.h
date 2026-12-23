// The render interface's reads of projectiles, named after the Lua API: each function reads what
// the Lua function of its name reads, for a reader with full view, and returns only the values the
// render interface uses, in plain types. Projectiles are named by their synced id, as Lua names
// them. Engine-free declarations; engine/recoil/spring/SpringProjectiles.cpp reads the engine.
#pragma once

#include "SpringValues.h"

#include <cstdint>
#include <optional>

namespace Spring {

// What the render interface reads of a projectile: Spring.GetProjectileType (weapon, piece),
// Spring.GetProjectileDefID (-1: none), Spring.GetProjectileOwnerID and Spring.GetProjectileTeamID
// (raw: Lua gives nothing for an owner outside the unit ids or an invalid team), and
// Spring.GetProjectilePosition, GetProjectileVelocity and GetProjectileGravity. hitscan: no Lua
// counterpart (a beam laser's or lightning's: it reaches its target when it is made).
struct ProjectileState {
	bool weapon;
	bool piece;
	bool hitscan;
	int weaponDefID;
	std::uint32_t ownerID; // as the engine keeps them: unsigned, the owner's 0xffffffff for none
	std::uint32_t teamID;
	int allyTeamID; // no Lua counterpart: the projectile's own (its owner's when it was made)
	Float3 position;
	Float3 velocity;
	float gravity;
};
// Empty for an id with no projectile.
std::optional<ProjectileState> GetProjectile(int projectileID);

// A hitscan projectile's beam: its start and target positions (no Lua counterpart) and
// Spring.GetProjectileTimeToLive.
struct Beam {
	Float3 start;
	Float3 target;
	int timeToLive;
};
Beam GetProjectileBeam(int projectileID);

// An explosion as the engine's Explosion call-in gives it (Lua's Explosion call-in has the weapon,
// the position and the owner): weaponDefID -1 for none (debris). wet: no Lua counterpart (the
// engine plays a weapon's wet hit sound for it: in or under water, CGameHelper::Explosion).
struct Explosion {
	int weaponDefID;
	Float3 position;
	float damageAreaOfEffect;
	bool wet;
	std::optional<int> ownerID;
	int ownerTeam; // the owner's
	bool seenByAll; // no Lua counterpart: the weapon or an effect of the explosion is alwaysVisible
};

} // namespace Spring
