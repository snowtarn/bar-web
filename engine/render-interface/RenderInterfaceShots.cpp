#include "RenderInterfaceShots.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <bit>
#include <cstring>

namespace RenderInterface {

namespace {

constexpr std::uint32_t WORD_BITS = 64;

struct WeaponType {
	std::string_view name;
	ShotKind kind;
};

constexpr WeaponType WEAPON_TYPES[] = {
	{"Cannon", ShotKind::Cannon},
	{"AircraftBomb", ShotKind::Bomb},
	{"LaserCannon", ShotKind::Laser},
	{"EmgCannon", ShotKind::Emg},
	{"MissileLauncher", ShotKind::Missile},
	{"StarburstLauncher", ShotKind::Starburst},
	{"TorpedoLauncher", ShotKind::Torpedo},
	{"Flame", ShotKind::Flame},
	{"DGun", ShotKind::Fireball},
	{"BeamLaser", ShotKind::Beam},
	{"LightningCannon", ShotKind::Lightning},
};

} // namespace

ShotKind ShotKindOfWeaponType(std::string_view type)
{
	for (const WeaponType& known: WEAPON_TYPES) {
		if (known.name == type)
			return known.kind;
	}
	return ShotKind::Other;
}

bool Harmless(std::span<const float> damages)
{
	return std::all_of(damages.begin(), damages.end(), [](float d) { return d == 0.0f; });
}

float HighestDamage(std::span<const float> damages)
{
	return damages.empty() ? 0.0f : *std::max_element(damages.begin(), damages.end());
}

SlotAllocator::SlotAllocator(std::uint32_t capacity)
	: words((capacity + WORD_BITS - 1) / WORD_BITS, 0)
	, capacity(capacity)
{
}

bool SlotAllocator::Used(std::uint32_t slot) const
{
	return (words[slot / WORD_BITS] >> (slot % WORD_BITS) & 1) != 0;
}

std::uint32_t SlotAllocator::Acquire()
{
	while (firstFree < words.size() && words[firstFree] == ~std::uint64_t{0})
		++firstFree;
	if (firstFree == words.size())
		return NO_SLOT;
	const std::uint32_t slot = firstFree * WORD_BITS + std::countr_one(words[firstFree]);
	if (slot >= capacity)
		return NO_SLOT;
	words[firstFree] |= std::uint64_t{1} << (slot % WORD_BITS);
	end = std::max(end, slot + 1);
	++inUse;
	return slot;
}

void SlotAllocator::Release(std::uint32_t slot)
{
	if (slot >= capacity || !Used(slot))
		return;
	words[slot / WORD_BITS] &= ~(std::uint64_t{1} << (slot % WORD_BITS));
	firstFree = std::min(firstFree, slot / WORD_BITS);
	--inUse;
	while (end > 0 && !Used(end - 1))
		--end;
}

void PredictPosition(const ProjectileRecord& keyframe, float k, float out[3])
{
	const float steps = k * (k + 1.0f) * 0.5f;
	for (int i = 0; i < 3; ++i)
		out[i] = keyframe.position[i] + k * keyframe.velocity[i] + steps * keyframe.acceleration[i];
}

bool LeftPrediction(const ProjectileRecord& keyframe, std::int32_t frame, const float position[3])
{
	float predicted[3];
	PredictPosition(keyframe, static_cast<float>(frame - keyframe.frame), predicted);
	float squared = 0.0f;
	for (int i = 0; i < 3; ++i)
		squared += (position[i] - predicted[i]) * (position[i] - predicted[i]);
	return squared > PROJECTILE_TOLERANCE * PROJECTILE_TOLERANCE;
}

ProjectileTable::ProjectileTable(Block& block)
	: header(block.ProjectileHeader())
	, slots(block.ProjectileSlots())
	, allocator(static_cast<std::uint32_t>(block.ProjectileSlots().size()))
{
}

void ProjectileTable::Write(std::uint32_t slot, const ProjectileRecord& record)
{
	ProjectileRecord& to = slots[slot];
	BeginWrite(to.sequence);
	StoreBody(to, record);
	EndWrite(to.sequence);
}

std::uint32_t ProjectileTable::Add(const ProjectileRecord& record)
{
	const std::uint32_t slot = allocator.Acquire();
	if (slot == NO_SLOT) {
		++noRoom;
		return NO_SLOT;
	}
	ProjectileRecord live = record;
	live.flags = PROJECTILE_LIVE;
	Write(slot, live);
	return slot;
}

void ProjectileTable::Update(std::uint32_t slot, const ProjectileRecord& record)
{
	ProjectileRecord corrected = record;
	corrected.flags = PROJECTILE_LIVE | PROJECTILE_CORRECTED;
	Write(slot, corrected);
}

void ProjectileTable::Remove(std::uint32_t slot)
{
	if (slot >= slots.size())
		return;
	ProjectileRecord empty = slots[slot];
	empty.kind = static_cast<std::uint8_t>(ShotKind::None);
	empty.flags = 0;
	Write(slot, empty);
	allocator.Release(slot);
}

void ProjectileTable::EndFrame()
{
	StoreRelaxed(header.liveCount, allocator.InUse());
	StoreRelaxed(header.noRoom, noRoom);
	StoreRelease(header.slotsInUse, allocator.End());
}

EventRing::EventRing(Block& block)
	: block(block)
	, header(block.EventHeader())
	, records(block.EventSlots())
{
}

std::uint32_t EventRing::Written() const
{
	return LoadRelaxed(header.written);
}

void EventRing::Publish(std::span<const EventRecord> events)
{
	const auto capacity = static_cast<std::uint32_t>(records.size());
	if (events.empty() || capacity == 0)
		return;
	if (events.size() > capacity) {
		StoreRelaxed(header.lost, LoadRelaxed(header.lost) + static_cast<std::uint32_t>(events.size() - capacity));
		events = events.last(capacity);
	}
	const std::uint32_t written = LoadRelaxed(header.written);
	const auto count = static_cast<std::uint32_t>(events.size());
	// Readers that check `reserved` after copying discard what this overwrites.
	Announce(header.reserved, written + count);
	for (std::uint32_t i = 0; i < count; ++i) {
		EventRecord event = events[i];
		event.epoch = block.Epoch();
		std::uint32_t words[sizeof(EventRecord) / 4];
		std::memcpy(words, &event, sizeof(words));
		std::uint32_t* out = WordsOf(records[(written + i) % capacity]);
		for (std::size_t w = 0; w < std::size(words); ++w)
			StoreRelaxed(out[w], words[w]);
	}
	StoreRelease(header.written, written + count);
}

} // namespace RenderInterface
