// Shots in the render interface, engine-free so that they are
// unit-tested natively:
// - the projectile table: one slot per projectile in flight, each a keyframe
//   from which a reader predicts the path (ProjectileRecord), written in place
//   under the slot's own sequence;
// - the event ring: explosions, weapons fired and beams, in order, with a
//   written/reserved counter pair for readers that skip frames;
// - the motion model shared by both sides: where a keyframe says the
//   projectile is k frames later, and when a new keyframe is due.
#pragma once

#include "RenderInterfaceBlock.h"

#include <cstdint>
#include <span>
#include <string_view>
#include <vector>

namespace RenderInterface {

constexpr std::uint32_t NO_SLOT = 0xffffffffu;

// The kind of shot of a weapon type as the weapon definition names it ("Cannon", ...).
ShotKind ShotKindOfWeaponType(std::string_view type);

// Whether a weapon with these damages (one per armour class) hurts nothing:
// then it is an effect, e.g. the footstep a walker's script detonates at every
// step (BAR's Titan and Juggernaut), and a renderer draws no fireball for it.
bool Harmless(std::span<const float> damages);

// The highest of a weapon's damages to the armour classes.
float HighestDamage(std::span<const float> damages);

// Hands out the lowest free slot, so that slots in use stay packed at the
// bottom and readers scan few. End() is one past the highest slot in use.
class SlotAllocator {
public:
	explicit SlotAllocator(std::uint32_t capacity);

	std::uint32_t Acquire(); // NO_SLOT when full
	void Release(std::uint32_t slot);
	std::uint32_t End() const { return end; }
	std::uint32_t InUse() const { return inUse; }

private:
	bool Used(std::uint32_t slot) const;

	std::vector<std::uint64_t> words; // bit set: slot in use
	std::uint32_t capacity;
	std::uint32_t firstFree = 0; // no free slot below this word
	std::uint32_t end = 0;
	std::uint32_t inUse = 0;
};

// The keyframe's position k frames after its frame (ProjectileRecord's rule).
void PredictPosition(const ProjectileRecord& keyframe, float k, float out[3]);

// Whether `position` at `frame` is further than PROJECTILE_TOLERANCE from the keyframe's prediction.
bool LeftPrediction(const ProjectileRecord& keyframe, std::int32_t frame, const float position[3]);

class ProjectileTable {
public:
	explicit ProjectileTable(Block& block);

	// Writes a new projectile (flags LIVE set here) into a free slot; NO_SLOT when full.
	std::uint32_t Add(const ProjectileRecord& record);
	// Replaces the slot's keyframe (flags LIVE | CORRECTED set here).
	void Update(std::uint32_t slot, const ProjectileRecord& record);
	// Empties the slot: kind None, flags 0, a new sequence.
	void Remove(std::uint32_t slot);
	// Publishes slotsInUse and liveCount for the frame.
	void EndFrame();

	const ProjectileRecord& Slot(std::uint32_t slot) const { return slots[slot]; }
	std::uint32_t SlotsInUse() const { return allocator.End(); }
	std::uint32_t NoRoom() const { return noRoom; }

private:
	void Write(std::uint32_t slot, const ProjectileRecord& record);

	ProjectileTableHeader& header;
	std::span<ProjectileRecord> slots;
	SlotAllocator allocator;
	std::uint32_t noRoom = 0;
};

class EventRing {
public:
	explicit EventRing(Block& block);

	// Appends one frame's events (if there are more than the ring holds, the
	// first ones are dropped and counted as lost), each with the block's epoch.
	void Publish(std::span<const EventRecord> events);
	std::uint32_t Written() const;

private:
	const Block& block; // whose seek epoch each event carries
	EventRingHeader& header;
	std::span<EventRecord> records;
};

} // namespace RenderInterface
