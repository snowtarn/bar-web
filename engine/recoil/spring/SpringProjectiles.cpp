// The engine side of spring/SpringProjectiles.h, next to the Lua functions in
// rts/Lua/LuaSyncedRead.cpp.

#include "SpringProjectiles.h"

#include "Sim/Projectiles/Projectile.h"
#include "Sim/Projectiles/ProjectileHandler.h"
#include "Sim/Projectiles/WeaponProjectiles/WeaponProjectile.h"
#include "Sim/Weapons/WeaponDef.h"

namespace Spring {

namespace {

Float3 Of(const float3& v)
{
	return {v.x, v.y, v.z};
}

const WeaponDef* WeaponDefOf(const CProjectile& projectile)
{
	return projectile.weapon ? static_cast<const CWeaponProjectile&>(projectile).GetWeaponDef() : nullptr;
}

} // namespace

std::optional<ProjectileState> GetProjectile(int projectileID)
{
	const CProjectile* p = projectileHandler.GetProjectileBySyncedID(projectileID);
	if (p == nullptr)
		return std::nullopt;
	const WeaponDef* def = WeaponDefOf(*p);
	return ProjectileState{p->weapon, p->piece, p->hitscan, def != nullptr ? def->id : -1, p->GetOwnerID(),
		p->GetTeamID(), p->GetAllyteamID(), Of(p->pos), Of(p->speed), p->mygravity};
}

Beam GetProjectileBeam(int projectileID)
{
	const auto& weapon = static_cast<const CWeaponProjectile&>(*projectileHandler.GetProjectileBySyncedID(projectileID));
	return {Of(weapon.GetStartPos()), Of(weapon.GetTargetPos()), weapon.GetTimeToLive()};
}

} // namespace Spring
