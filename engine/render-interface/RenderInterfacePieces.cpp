#include "RenderInterfacePieces.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace RenderInterface {

namespace {

constexpr float TRANSLATION_LIMIT = 32767.0f;

constexpr double ANGLE_LIMIT = 1e15; // far beyond any angle, below where doubles lose whole steps

// Nearest whole number, halves rounded up (the same in every language).
double Nearest(double value)
{
	return std::floor(value + 0.5);
}

std::int16_t QuantiseTranslation(float value, bool& clamped)
{
	const double steps = Nearest(static_cast<double>(value) / PIECE_TRANSLATION_STEP);
	const bool outside = !(std::fabs(steps) <= TRANSLATION_LIMIT); // also NaN
	clamped = clamped || outside;
	if (outside)
		return static_cast<std::int16_t>(std::isnan(steps) ? 0.0 : std::copysign(TRANSLATION_LIMIT, steps));
	return static_cast<std::int16_t>(steps);
}

// An angle in turns of 65536, wrapped: the same rotation whatever whole turns it holds.
std::int16_t QuantiseAngle(float radians)
{
	const double steps = Nearest(static_cast<double>(radians) / PIECE_ANGLE_STEP);
	if (!(std::fabs(steps) <= ANGLE_LIMIT)) // also NaN
		return 0;
	return static_cast<std::int16_t>(static_cast<std::uint16_t>(static_cast<std::int64_t>(steps) & 0xffff));
}

} // namespace

PieceRecord Quantise(const PieceTransform& transform)
{
	PieceRecord record{};
	bool clamped = false;
	for (int i = 0; i < 3; ++i) {
		record.translation[i] = QuantiseTranslation(transform.translation[i], clamped);
		record.rotation[i] = QuantiseAngle(transform.rotation[i]);
	}
	record.flags = (transform.visible ? 0u : PIECE_HIDDEN) | (clamped ? PIECE_CLAMPED : 0u);
	return record;
}

bool SameRecord(const PieceRecord& a, const PieceRecord& b)
{
	return std::memcmp(&a, &b, sizeof(PieceRecord)) == 0;
}

PiecePool::PiecePool(Block& block)
	: directory(block.PieceDirectory())
	, pool(block.PiecePool())
{
}

PieceDirectoryEntry& PiecePool::entry(std::uint32_t id) const
{
	return directory[id];
}

std::uint32_t PiecePool::Allocate(std::uint32_t count)
{
	if (count < freed.size() && !freed[count].empty()) {
		const std::uint32_t first = freed[count].back();
		freed[count].pop_back();
		return first;
	}
	if (pool.size() - next < count)
		return UINT32_MAX;
	const std::uint32_t first = next;
	next += count;
	return first;
}

void PiecePool::Free(std::uint32_t first, std::uint32_t count)
{
	if (count >= freed.size())
		freed.resize(count + 1);
	freed[count].push_back(first);
}

bool PiecePool::Add(std::uint32_t id, std::uint16_t unitDefId, std::uint16_t count, std::int32_t frame)
{
	if (id >= directory.size())
		return false;
	Remove(id);
	const std::uint32_t first = count > 0 ? Allocate(count) : UINT32_MAX;
	const bool room = first != UINT32_MAX;
	PieceDirectoryEntry& e = entry(id);
	BeginWrite(e.sequence);
	if (room) {
		for (std::uint32_t i = 0; i < count; ++i) {
			std::uint32_t* words = WordsOf(pool[first + i]);
			for (std::size_t w = 0; w < sizeof(PieceRecord) / 4; ++w)
				StoreRelaxed(words[w], 0u);
		}
		inUse += count;
	}
	StoreRelaxed(e.frame, frame);
	StoreRelaxed(e.firstRecord, room ? first : 0u);
	StoreRelaxed(WordsOf(e)[3], (room ? count : 0u) | (static_cast<std::uint32_t>(unitDefId) << 16));
	EndWrite(e.sequence);
	return room;
}

void PiecePool::Remove(std::uint32_t id)
{
	if (id >= directory.size())
		return;
	PieceDirectoryEntry& e = entry(id);
	const std::uint32_t count = e.pieceCount;
	if (count == 0)
		return;
	// Readers of the old records see the sequence change before the records are reused.
	BeginWrite(e.sequence);
	StoreRelaxed(WordsOf(e)[3], static_cast<std::uint32_t>(e.unitDefId) << 16);
	EndWrite(e.sequence);
	Free(e.firstRecord, count);
	inUse -= count;
}

std::span<const PieceRecord> PiecePool::Records(std::uint32_t id) const
{
	if (id >= directory.size())
		return {};
	const PieceDirectoryEntry& e = entry(id);
	return {pool.data() + e.firstRecord, e.pieceCount};
}

void PiecePool::Write(std::uint32_t id, std::int32_t frame, std::span<const PieceChange> changes)
{
	PieceDirectoryEntry& e = entry(id);
	if (changes.empty() || e.pieceCount == 0)
		return;
	BeginWrite(e.sequence);
	for (const PieceChange& change: changes) {
		if (change.piece >= e.pieceCount)
			continue;
		std::uint32_t words[sizeof(PieceRecord) / 4];
		std::memcpy(words, &change.record, sizeof(words));
		std::uint32_t* out = WordsOf(pool[e.firstRecord + change.piece]);
		for (std::size_t w = 0; w < std::size(words); ++w)
			StoreRelaxed(out[w], words[w]);
	}
	StoreRelaxed(e.frame, frame);
	EndWrite(e.sequence);
}

} // namespace RenderInterface
