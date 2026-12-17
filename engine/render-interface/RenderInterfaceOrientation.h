// Orientations and fractions as the render interface carries them,
// engine-free so that they are unit-tested natively: a rotation (the engine's
// rightdir, updir and frontdir) as a quantised unit quaternion, and fractions
// (health, build progress) as 16-bit numbers. Also a cache that keeps each
// object's quaternion while its direction vectors stay the same, so that the
// exporter converts only the objects that turned.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <array>
#include <atomic>
#include <cstdint>
#include <vector>

namespace RenderInterface {

using PackedOrientation = std::array<std::int16_t, 4>;

// The engine's direction vectors of an object (CSolidObject's rightdir, updir,
// frontdir); model space goes to the world as x -> -right, y -> up, z -> front.
struct Directions {
	float right[3];
	float up[3];
	float front[3];
};

// The rotation's unit quaternion (x, y, z, w), w >= 0, in 1/ORIENTATION_SCALE.
PackedOrientation PackOrientation(const Directions& directions);

// The rotation about y that faces (sin heading, 0, cos heading), as PackOrientation gives it.
PackedOrientation PackHeading(float heading);

// A fraction clamped to 0..1, in 1/FRACTION_SCALE (rounded); NaN counts as 0.
std::uint16_t PackFraction(float fraction);

// Per object id: the directions last converted and their quaternion. Get may
// be called from several threads at once for different ids.
class OrientationCache {
public:
	explicit OrientationCache(std::uint32_t capacity);

	PackedOrientation Get(std::uint32_t id, const Directions& directions);
	std::uint64_t Conversions() const { return conversions.load(std::memory_order_relaxed); }

private:
	struct Entry {
		Directions directions;
		PackedOrientation packed;
		bool known;
	};
	std::vector<Entry> entries;
	std::atomic<std::uint64_t> conversions = 0;
};

} // namespace RenderInterface
