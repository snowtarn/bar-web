#include "RenderInterfaceTerrain.h"
#include "RenderInterfaceBlock.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <cstring>

namespace RenderInterface {

namespace {

// `r` clamped to a map of width by height vertices; false if nothing is left.
bool Clamp(TerrainChangeRecord& r, int x1, int z1, int x2, int z2, std::uint32_t width, std::uint32_t height)
{
	x1 = std::max(x1, 0);
	z1 = std::max(z1, 0);
	x2 = std::min(x2, static_cast<int>(width) - 1);
	z2 = std::min(z2, static_cast<int>(height) - 1);
	if (x1 > x2 || z1 > z2)
		return false;
	r.x1 = static_cast<std::uint16_t>(x1);
	r.z1 = static_cast<std::uint16_t>(z1);
	r.x2 = static_cast<std::uint16_t>(x2);
	r.z2 = static_cast<std::uint16_t>(z2);
	return true;
}

TerrainChangeRecord Bounds(std::span<const TerrainChangeRecord> rects)
{
	TerrainChangeRecord out = rects.front();
	for (const TerrainChangeRecord& r: rects) {
		out.x1 = std::min(out.x1, r.x1);
		out.z1 = std::min(out.z1, r.z1);
		out.x2 = std::max(out.x2, r.x2);
		out.z2 = std::max(out.z2, r.z2);
	}
	return out;
}

// Every word of `value` into `to`, as a reader may read it meanwhile.
void StoreRecord(TerrainChangeRecord& to, const TerrainChangeRecord& value)
{
	std::uint32_t words[sizeof(value) / 4];
	std::memcpy(words, &value, sizeof(value));
	std::uint32_t* out = WordsOf(to);
	for (std::size_t i = 0; i < sizeof(value) / 4; ++i)
		StoreRelaxed(out[i], words[i]);
}

bool Same(const TerrainChangeRecord& a, const TerrainChangeRecord& b)
{
	return a.x1 == b.x1 && a.z1 == b.z1 && a.x2 == b.x2 && a.z2 == b.z2;
}

} // namespace

void TerrainLog::Changed(int x1, int z1, int x2, int z2)
{
	TerrainChangeRecord r{};
	// clamped to u16 here; to the map when published
	const auto keep = [](int v) { return std::clamp(v, 0, 0xffff); };
	if (x2 < 0 || z2 < 0)
		return;
	r.x1 = static_cast<std::uint16_t>(keep(x1));
	r.z1 = static_cast<std::uint16_t>(keep(z1));
	r.x2 = static_cast<std::uint16_t>(keep(x2));
	r.z2 = static_cast<std::uint16_t>(keep(z2));
	if (!pending.empty() && Same(pending.back(), r))
		return;
	pending.push_back(r);
}

std::uint32_t TerrainLog::Publish(Block& block, std::int32_t frame, std::span<const float> heights)
{
	const std::uint32_t width = block.HeightmapWidth();
	const std::uint32_t height = block.HeightmapHeight();
	clamped.clear();
	for (const TerrainChangeRecord& p: pending) {
		TerrainChangeRecord r{};
		if (Clamp(r, p.x1, p.z1, p.x2, p.z2, width, height))
			clamped.push_back(r);
	}
	pending.clear();
	const std::span<TerrainChangeRecord> records = block.TerrainRecords();
	if (clamped.empty() || records.empty())
		return 0;
	if (clamped.size() > TERRAIN_CHANGES_PER_FRAME)
		clamped = {Bounds(clamped)};

	TerrainLogHeader& log = block.TerrainHeader();
	const std::span<float> out = block.Heights();
	BeginWrite(log.sequence);
	std::uint32_t written = LoadRelaxed(log.written);
	for (TerrainChangeRecord& r: clamped) {
		r.frame = frame;
		for (std::uint32_t z = r.z1; z <= r.z2; ++z) {
			const std::size_t row = std::size_t(z) * width;
			for (std::uint32_t x = r.x1; x <= r.x2; ++x)
				StoreRelaxed(out[row + x], heights[row + x]);
		}
		StoreRecord(records[written % records.size()], r);
		++written;
	}
	StoreRelaxed(log.frame, frame);
	StoreRelaxed(log.written, written);
	EndWrite(log.sequence);
	return static_cast<std::uint32_t>(clamped.size());
}

} // namespace RenderInterface
