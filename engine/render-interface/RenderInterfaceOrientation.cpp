#include "RenderInterfaceOrientation.h"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace RenderInterface {

namespace {

// m[row][column] of the rotation whose columns are -right, up, front.
struct Rotation {
	float m[3][3];
};

Rotation RotationOf(const Directions& d)
{
	Rotation r{};
	for (int row = 0; row < 3; ++row) {
		r.m[row][0] = -d.right[row];
		r.m[row][1] = d.up[row];
		r.m[row][2] = d.front[row];
	}
	return r;
}

// Shepperd's method: the largest of w, x, y, z decides the square root taken.
std::array<float, 4> QuaternionOf(const Rotation& r)
{
	const auto& m = r.m;
	const float trace = m[0][0] + m[1][1] + m[2][2];
	if (trace > 0.0f) {
		const float s = std::sqrt(trace + 1.0f) * 2.0f;
		return {(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, 0.25f * s};
	}
	if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
		const float s = std::sqrt(1.0f + m[0][0] - m[1][1] - m[2][2]) * 2.0f;
		return {0.25f * s, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s};
	}
	if (m[1][1] > m[2][2]) {
		const float s = std::sqrt(1.0f + m[1][1] - m[0][0] - m[2][2]) * 2.0f;
		return {(m[0][1] + m[1][0]) / s, 0.25f * s, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s};
	}
	const float s = std::sqrt(1.0f + m[2][2] - m[0][0] - m[1][1]) * 2.0f;
	return {(m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, 0.25f * s, (m[1][0] - m[0][1]) / s};
}

std::int16_t Quantise(float component)
{
	const float scaled = std::round(std::clamp(component, -1.0f, 1.0f) * ORIENTATION_SCALE);
	return static_cast<std::int16_t>(scaled);
}

// Normalised (the engine's vectors are not exactly orthonormal), w >= 0, quantised.
PackedOrientation Pack(std::array<float, 4> q)
{
	const float length = std::sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
	if (!(length > 0.0f))
		return {0, 0, 0, static_cast<std::int16_t>(ORIENTATION_SCALE)};
	const float sign = q[3] < 0.0f ? -1.0f : 1.0f;
	PackedOrientation packed{};
	for (int i = 0; i < 4; ++i)
		packed[i] = Quantise(sign * q[i] / length);
	return packed;
}

} // namespace

PackedOrientation PackOrientation(const Directions& directions)
{
	return Pack(QuaternionOf(RotationOf(directions)));
}

PackedOrientation PackHeading(float heading)
{
	return Pack({0.0f, std::sin(heading / 2.0f), 0.0f, std::cos(heading / 2.0f)});
}

std::uint16_t PackFraction(float fraction)
{
	const float clamped = std::isnan(fraction) ? 0.0f : std::clamp(fraction, 0.0f, 1.0f);
	return static_cast<std::uint16_t>(clamped * FRACTION_SCALE + 0.5f); // rounded: the value is not negative
}

OrientationCache::OrientationCache(std::uint32_t capacity)
	: entries(capacity)
{
}

PackedOrientation OrientationCache::Get(std::uint32_t id, const Directions& directions)
{
	if (id >= entries.size())
		return PackOrientation(directions);
	Entry& entry = entries[id];
	if (entry.known && std::memcmp(&entry.directions, &directions, sizeof(Directions)) == 0)
		return entry.packed;
	entry = {directions, PackOrientation(directions), true};
	conversions.fetch_add(1, std::memory_order_relaxed);
	return entry.packed;
}

} // namespace RenderInterface
