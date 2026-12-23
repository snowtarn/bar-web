#include "RenderInterfaceProjectiles.h"
#include "RenderInterfaceGameStats.h"
#include "RenderInterfaceStats.h"


#include "SpringDefs.h"
#include "SpringGame.h"
#include "SpringProjectiles.h"

#include <algorithm>
#include <chrono>
#include <cmath>

namespace RenderInterface {

namespace {

std::uint32_t Colour(const Spring::Float3& rgb)
{
	const auto channel = [](float c) { return static_cast<std::uint32_t>(std::clamp(c, 0.0f, 1.0f) * 255.0f + 0.5f); };
	return channel(rgb.x) | channel(rgb.y) << 8 | channel(rgb.z) << 16 | 255u << 24;
}

std::uint8_t TeamOf(int team)
{
	return team >= 0 && team < NO_TEAM ? static_cast<std::uint8_t>(team) : NO_TEAM;
}

std::uint16_t WeaponIdOf(int weaponDefId)
{
	return weaponDefId >= 0 ? static_cast<std::uint16_t>(weaponDefId) : NO_WEAPON;
}

void Copy3(float to[3], const Spring::Float3& from)
{
	to[0] = from.x;
	to[1] = from.y;
	to[2] = from.z;
}

WeaponDefRecord RecordOf(int id)
{
	const Spring::WeaponDef def = Spring::GetWeaponDef(id);
	WeaponDefRecord record{};
	record.id = static_cast<std::uint32_t>(id);
	record.flags = WEAPON_PRESENT;
	record.kind = static_cast<std::uint32_t>(ShotKindOfWeaponType(def.type));
	record.colour = Colour(def.color);
	record.size = def.size;
	record.thickness = def.thickness;
	record.areaOfEffect = def.damageAreaOfEffect;
	record.range = def.range;
	if (Harmless(def.damages))
		record.flags |= WEAPON_HARMLESS;
	record.damage = HighestDamage(def.damages);
	if (def.paralyzer)
		record.flags |= WEAPON_PARALYSER;
	if (IsNuclear(id))
		record.flags |= WEAPON_NUCLEAR;
	bool whole = CopyString(record.name, def.name);
	if (!def.modelName.empty()) {
		record.flags |= WEAPON_MODEL;
		whole &= CopyString(record.model, def.modelName);
	}
	if (!whole)
		record.flags |= WEAPON_TRUNCATED;
	return record;
}

} // namespace

std::uint32_t WeaponDefCount()
{
	return static_cast<std::uint32_t>(Spring::GetWeaponDefCount());
}

void FillWeaponDefs(std::span<WeaponDefRecord> records)
{
	const std::size_t count = static_cast<std::size_t>(Spring::GetWeaponDefCount());
	for (std::size_t i = 0; i < records.size() && i < count; ++i)
		records[i] = RecordOf(static_cast<int>(i));
}

Projectiles::Projectiles(Block& block)
	: table(block)
	, ring(block)
{
	const int count = Spring::GetWeaponDefCount();
	kinds.resize(static_cast<std::size_t>(count), ShotKind::Other);
	thickness.resize(static_cast<std::size_t>(count), 0.0f);
	gravityAffected.resize(static_cast<std::size_t>(count), false);
	for (int id = 0; id < count; ++id) {
		const Spring::WeaponDef def = Spring::GetWeaponDef(id);
		kinds[static_cast<std::size_t>(id)] = ShotKindOfWeaponType(def.type);
		thickness[static_cast<std::size_t>(id)] = def.thickness;
		gravityAffected[static_cast<std::size_t>(id)] = def.gravityAffected;
	}
}

ShotKind Projectiles::KindOf(const Spring::ProjectileState& projectile) const
{
	if (projectile.piece)
		return ShotKind::Debris;
	const int def = projectile.weaponDefID;
	if (def < 0 || def >= static_cast<int>(kinds.size()))
		return ShotKind::Other;
	return kinds[static_cast<std::size_t>(def)];
}

// Called from inside the projectile's base constructor: only the base class's
// fields (position, speed, owner, weapon definition, start and target) are set.
void Projectiles::Created(int projectileId, std::int32_t frame)
{
	const auto projectile = Spring::GetProjectile(projectileId);
	if (!projectile)
		return;
	const ShotKind kind = KindOf(*projectile);
	stats.created++;
	stats.createdByKind[static_cast<std::size_t>(kind)]++;
	if (projectile->hitscan) {
		Beam(projectileId, *projectile, kind, frame);
		return;
	}
	Fired(*projectile, kind, frame);
	const auto id = static_cast<std::size_t>(projectileId);
	if (id >= indexById.size())
		indexById.resize(std::max<std::size_t>(id + 1, indexById.size() * 2), 0);
	Tracked tracked{};
	tracked.id = projectileId;
	tracked.slot = NO_SLOT;
	live.push_back(tracked);
	indexById[id] = static_cast<std::uint32_t>(live.size());
}

// One WeaponFired event per shot: projectiles one weapon creates one after the
// other (a shotgun's pellets) are one event.
void Projectiles::Fired(const Spring::ProjectileState& projectile, ShotKind kind, std::int32_t frame)
{
	if (projectile.weaponDefID < 0 || projectile.ownerID == NO_UNIT)
		return;
	const auto same = [&](const EventRecord& e) {
		return e.type == static_cast<std::uint8_t>(EventType::WeaponFired) && e.unitId == projectile.ownerID &&
			e.weaponDefId == WeaponIdOf(projectile.weaponDefID);
	};
	if (!events.empty() && same(events.back()))
		return;
	EventRecord event{};
	event.frame = frame;
	event.type = static_cast<std::uint8_t>(EventType::WeaponFired);
	event.kind = static_cast<std::uint8_t>(kind);
	event.weaponDefId = WeaponIdOf(projectile.weaponDefID);
	Copy3(event.position, projectile.position);
	Copy3(event.vector, projectile.velocity);
	event.unitId = projectile.ownerID;
	event.team = TeamOf(static_cast<int>(projectile.teamID));
	events.push_back(event);
	stats.fired++;
}

void Projectiles::Beam(int projectileId, const Spring::ProjectileState& projectile, ShotKind kind, std::int32_t frame)
{
	const Spring::Beam beam = Spring::GetProjectileBeam(projectileId);
	EventRecord event{};
	event.frame = frame;
	event.type = static_cast<std::uint8_t>(EventType::Beam);
	event.kind = static_cast<std::uint8_t>(kind);
	event.weaponDefId = WeaponIdOf(projectile.weaponDefID);
	Copy3(event.position, beam.start);
	Copy3(event.vector, beam.target);
	event.radius = projectile.weaponDefID >= 0 ? thickness[static_cast<std::size_t>(projectile.weaponDefID)] : 0.0f;
	event.unitId = projectile.ownerID;
	event.team = TeamOf(static_cast<int>(projectile.teamID));
	event.duration = static_cast<std::uint16_t>(std::clamp(beam.timeToLive, 1, 0xffff));
	events.push_back(event);
	stats.beams++;
}

void Projectiles::Exploded(const Spring::Explosion& explosion, std::int32_t frame)
{
	EventRecord event{};
	event.frame = frame;
	event.type = static_cast<std::uint8_t>(EventType::Explosion);
	event.weaponDefId = WeaponIdOf(explosion.weaponDefID);
	event.kind = static_cast<std::uint8_t>(explosion.weaponDefID >= 0 && explosion.weaponDefID < static_cast<int>(kinds.size())
		? kinds[static_cast<std::size_t>(explosion.weaponDefID)] : ShotKind::Debris);
	Copy3(event.position, explosion.position);
	event.radius = explosion.damageAreaOfEffect;
	event.unitId = explosion.ownerID ? static_cast<std::uint32_t>(*explosion.ownerID) : NO_UNIT;
	event.flags = explosion.seenByAll ? EXPLOSION_EVENT_SEEN_BY_ALL : 0;
	event.team = explosion.ownerID ? TeamOf(explosion.ownerTeam) : NO_TEAM;
	events.push_back(event);
	stats.explosions++;
}

void Projectiles::Destroyed(int projectileId)
{
	const auto id = static_cast<std::size_t>(projectileId);
	if (id >= indexById.size() || indexById[id] == 0)
		return;
	const std::uint32_t index = indexById[id] - 1;
	if (live[index].slot != NO_SLOT)
		gone.push_back(live[index].slot);
	Forget(index);
}

// Removes live[index], moving the last one into its place.
void Projectiles::Forget(std::uint32_t index)
{
	indexById[static_cast<std::size_t>(live[index].id)] = 0;
	if (index + 1 != live.size()) {
		live[index] = live.back();
		indexById[static_cast<std::size_t>(live[index].id)] = index + 1;
	}
	live.pop_back();
}

// The first keyframe, from the projectile's own speed: the engine moves a
// ballistic shot by its speed after adding gravity (CProjectile::Update), so
// the next step is speed + gravity; a fireball adds gravity after moving.
ProjectileRecord Projectiles::Initial(const Tracked& tracked, const Spring::ProjectileState& p, std::int32_t frame) const
{
	const ShotKind kind = KindOf(p);
	ProjectileRecord record{};
	record.frame = frame;
	record.id = static_cast<std::uint32_t>(tracked.id);
	record.kind = static_cast<std::uint8_t>(kind);
	record.team = TeamOf(static_cast<int>(p.teamID));
	record.weaponDefId = WeaponIdOf(p.weaponDefID);
	Copy3(record.position, p.position);
	Copy3(record.velocity, p.velocity);
	const bool falls = kind == ShotKind::Cannon || kind == ShotKind::Bomb || kind == ShotKind::Debris;
	const bool fireball = kind == ShotKind::Fireball && p.weaponDefID >= 0 && gravityAffected[static_cast<std::size_t>(p.weaponDefID)];
	if (falls || fireball)
		record.acceleration[1] = p.gravity;
	if (fireball)
		record.velocity[1] -= p.gravity;
	record.ownerId = p.ownerID;
	record.createdFrame = frame;
	return record;
}

// A keyframe from the path itself: the last step as velocity, the change of
// the last two steps as acceleration (this holds for any order of moving and
// accelerating, since the formula's next step is velocity + acceleration).
ProjectileRecord Projectiles::Corrected(const Tracked& tracked, const float position[3], std::int32_t frame) const
{
	ProjectileRecord record = tracked.keyframe;
	record.frame = frame;
	for (int i = 0; i < 3; ++i) {
		const float step = position[i] - tracked.previous[i];
		record.position[i] = position[i];
		record.velocity[i] = step;
		if (tracked.history >= 2)
			record.acceleration[i] = step - (tracked.previous[i] - tracked.beforePrevious[i]);
	}
	return record;
}

// Returns whether a slot was written.
bool Projectiles::PublishOne(Tracked& tracked, std::int32_t frame)
{
	const auto projectile = Spring::GetProjectile(tracked.id);
	if (!projectile) // destroyed without the call-in (should not happen)
		return false;
	float position[3];
	Copy3(position, projectile->position);
	bool written = false;
	if (tracked.refused)
		return false;
	if (tracked.slot == NO_SLOT) {
		tracked.keyframe = Initial(tracked, *projectile, frame);
		tracked.slot = table.Add(tracked.keyframe);
		tracked.refused = tracked.slot == NO_SLOT;
		written = !tracked.refused;
		tracked.history = 0;
	} else if (LeftPrediction(tracked.keyframe, frame, position)) {
		tracked.keyframe = Corrected(tracked, position, frame);
		table.Update(tracked.slot, tracked.keyframe);
		stats.corrections++;
		stats.correctionsByKind[tracked.keyframe.kind & 15]++;
		written = true;
	}
	std::copy_n(tracked.previous, 3, tracked.beforePrevious);
	std::copy_n(position, 3, tracked.previous);
	tracked.history = std::min<std::uint32_t>(tracked.history + 1, 2);
	return written;
}

ShotsWritten Projectiles::Publish(std::int32_t frame)
{
	const auto start = std::chrono::steady_clock::now();
	std::uint32_t written = 0;
	for (const std::uint32_t slot: gone)
		table.Remove(slot);
	written += static_cast<std::uint32_t>(gone.size());
	gone.clear();
	for (Tracked& tracked: live)
		written += PublishOne(tracked, frame) ? 1 : 0;
	table.EndFrame();
	ring.Publish(events);

	const ShotsWritten result{written, static_cast<std::uint32_t>(events.size())};
	stats.bytesPerFrame.push_back(result.Bytes());
	stats.liveSum += live.size();
	if (live.size() > stats.liveMax) {
		stats.liveMax = static_cast<std::uint32_t>(live.size());
		stats.liveMaxFrame = frame;
	}
	if (events.size() > stats.eventsMax) {
		stats.eventsMax = static_cast<std::uint32_t>(events.size());
		stats.eventsMaxFrame = frame;
	}
	stats.eventsWindow += events.size();
	stats.framesWindow++;
	stats.slotsMax = std::max(stats.slotsMax, table.SlotsInUse());
	events.clear();
	stats.seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
	return result;
}

void Projectiles::LogSummary()
{
	const auto& bytes = stats.bytesPerFrame;
	if (bytes.empty())
		return;
	const double frames = static_cast<double>(bytes.size());
	const ByteSummary b = Summarise(bytes);
	Spring::Echo("[RenderInterface] shots: %zu frames, bytes per frame mean %.0f, p50 %u, p99 %u, max %u; mean %.2f us per frame",
		bytes.size(), b.mean, b.p50, b.p99, b.max, stats.seconds * 1e6 / frames);
	Spring::Echo("[RenderInterface] shots: %llu projectiles (%llu beams), %llu fired, %llu explosions, %llu corrections; "
		"live mean %.1f, max %u at frame %d, now %zu; slots in use max %u; events per frame max %u at frame %d, "
		"mean %.1f since the last summary; table full %u times",
		static_cast<unsigned long long>(stats.created), static_cast<unsigned long long>(stats.beams),
		static_cast<unsigned long long>(stats.fired), static_cast<unsigned long long>(stats.explosions),
		static_cast<unsigned long long>(stats.corrections), static_cast<double>(stats.liveSum) / frames, stats.liveMax,
		stats.liveMaxFrame, live.size(), stats.slotsMax, stats.eventsMax, stats.eventsMaxFrame,
		static_cast<double>(stats.eventsWindow) / std::max<std::uint32_t>(stats.framesWindow, 1), table.NoRoom());
	stats.eventsWindow = 0;
	stats.framesWindow = 0;
	std::string byKind;
	for (std::size_t k = 0; k < 16; ++k) {
		if (stats.createdByKind[k] == 0)
			continue;
		byKind += " " + std::to_string(k) + ":" + std::to_string(stats.createdByKind[k]) + "/" +
			std::to_string(stats.correctionsByKind[k]);
	}
	Spring::Echo("[RenderInterface] shots by kind (created/corrections):%s", byKind.c_str());
}

} // namespace RenderInterface
