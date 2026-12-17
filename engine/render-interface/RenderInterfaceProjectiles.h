// Projectiles and battle events, read through the spring/ layer (engine-free) and written into
// the block's projectile table and event ring (RenderInterfaceShots.h).
//
// The engine announces a projectile from inside its base constructor
// (ProjectileCreated), before the derived class has set its own fields, so a
// new projectile is only remembered there and read in GameFramePost, after the
// frame. Hitscan weapons (beam lasers, lightning) become a Beam event at once
// (their end points are set by then) and are not tracked. Every frame each
// tracked projectile's position (a plain field read) is compared with its
// keyframe's prediction; a new keyframe is written only when it left it.
// Only synced projectiles come here (their ids are the synced ones).
#pragma once

#include "RenderInterfaceShots.h"

#include <cstdint>
#include <span>
#include <vector>

#include "SpringProjectiles.h"

namespace RenderInterface {

// Records for weapon definition ids 0..WeaponDefCount()-1.
std::uint32_t WeaponDefCount();
void FillWeaponDefs(std::span<WeaponDefRecord> records);

struct ShotStats {
	std::vector<std::uint32_t> bytesPerFrame; // projectile records and events written
	std::uint64_t created = 0;
	std::uint64_t beams = 0;
	std::uint64_t explosions = 0;
	std::uint64_t fired = 0;
	std::uint64_t corrections = 0;
	std::uint64_t correctionsByKind[16] = {};
	std::uint64_t createdByKind[16] = {};
	std::uint64_t liveSum = 0;
	std::uint32_t liveMax = 0;
	std::int32_t liveMaxFrame = -1;
	std::uint32_t eventsMax = 0;
	std::int32_t eventsMaxFrame = -1;
	std::uint64_t eventsWindow = 0;   // events since the last summary
	std::uint32_t framesWindow = 0;
	std::uint32_t slotsMax = 0;
	double seconds = 0.0;
};

// What one frame wrote: projectile slots and events.
struct ShotsWritten {
	std::uint32_t slots = 0;
	std::uint32_t events = 0;
	std::uint32_t Bytes() const { return slots * sizeof(ProjectileRecord) + events * sizeof(EventRecord); }
};

class Projectiles {
public:
	explicit Projectiles(Block& block);

	void Created(int projectileId, std::int32_t frame);
	void Destroyed(int projectileId);
	void Exploded(const Spring::Explosion& explosion, std::int32_t frame);
	// An event made elsewhere (a Sound event), published with this frame's in order.
	void Add(const EventRecord& event) { events.push_back(event); }

	// Empties the slots of projectiles gone, publishes new projectiles and the
	// keyframes of those that left their prediction, then the frame's events.
	// Returns the slots and events written.
	ShotsWritten Publish(std::int32_t frame);
	void LogSummary(); // also starts a new window for the per-summary means

private:
	struct Tracked {
		int id;                         // the projectile's synced id
		std::uint32_t slot;             // NO_SLOT: not yet published (or no room)
		ProjectileRecord keyframe;
		float previous[3];              // position at the last frame
		float beforePrevious[3];        // and the one before
		std::uint32_t history;          // positions known (0..2)
		bool refused;                   // the table was full when it was new: never published
	};

	ShotKind KindOf(const Spring::ProjectileState& projectile) const;
	void Fired(const Spring::ProjectileState& projectile, ShotKind kind, std::int32_t frame);
	void Beam(int projectileId, const Spring::ProjectileState& projectile, ShotKind kind, std::int32_t frame);
	ProjectileRecord Initial(const Tracked& tracked, const Spring::ProjectileState& p, std::int32_t frame) const;
	ProjectileRecord Corrected(const Tracked& tracked, const float position[3], std::int32_t frame) const;
	bool PublishOne(Tracked& tracked, std::int32_t frame);
	void Forget(std::uint32_t index);

	ProjectileTable table;
	EventRing ring;
	std::vector<ShotKind> kinds;          // by weapon definition id
	std::vector<float> thickness;         // by weapon definition id (WeaponDefs[id].visuals.thickness)
	std::vector<bool> gravityAffected;    // by weapon definition id
	std::vector<Tracked> live;
	std::vector<std::uint32_t> indexById; // projectile id -> index in live + 1 (0: not tracked)
	std::vector<std::uint32_t> gone;      // slots to empty with the next frame
	std::vector<EventRecord> events;      // this frame's
	ShotStats stats;
};

} // namespace RenderInterface
