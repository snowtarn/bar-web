#include "RenderInterfaceUnitPieces.h"
#include "RenderInterfaceStats.h"


#include "SpringGame.h"
#include "SpringThreads.h"
#include "SpringUnits.h"

#include <algorithm>
#include <chrono>
#include <cstring>
#include <limits>

namespace RenderInterface {

namespace {

constexpr int UNITS_PER_TASK = 32;   // units one worker thread takes at a time

constexpr std::uint32_t DIRECTORY_ENTRY_BYTES = sizeof(PieceDirectoryEntry);
constexpr std::uint32_t RECORD_BYTES = sizeof(PieceRecord);

// What the script set on the piece.
PieceTransform TransformOf(const Spring::PieceScript& piece)
{
	const Spring::Float3& t = piece.translation;
	const Spring::Float3& r = piece.rotation;
	return {{t.x, t.y, t.z}, {r.x, r.y, r.z}, piece.visible};
}

double SecondsSince(std::chrono::steady_clock::time_point start)
{
	return std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
}

} // namespace

void PieceCounts::Add(const PieceCounts& other)
{
	records += other.records;
	units += other.units;
	unitsCompared += other.unitsCompared;
	piecesCompared += other.piecesCompared;
	clamped += other.clamped;
	blocked += other.blocked;
}

UnitPieces::UnitPieces(Block& block)
	: pool(block)
	, tracked(block.PieceDirectory().size(), 0)
	, workers(static_cast<std::size_t>(Spring::GetWorkerThreadCount()))
{
	for (const int unit: Spring::GetAllUnits())
		Added(unit);
}

void UnitPieces::Added(int unit)
{
	created.push_back(static_cast<std::uint32_t>(unit));
}

void UnitPieces::Removed(int unit)
{
	removed.push_back(static_cast<std::uint32_t>(unit));
}

void UnitPieces::Publish(int frame, std::uint32_t& records, std::uint32_t& units)
{
	const std::uint32_t emptied = EmptyRemoved();
	const auto trackStart = std::chrono::steady_clock::now();
	TrackCreated(frame);
	const auto compareStart = std::chrono::steady_clock::now();
	stats.trackSeconds += std::chrono::duration<double>(compareStart - trackStart).count();

	const std::vector<int> active = Spring::GetAllUnits();
	const int count = static_cast<int>(active.size());
	for (Worker& worker: workers) {
		worker.counts = {};
		worker.untracked.clear();
	}
	Spring::ForEachInParallel(0, count, UNITS_PER_TASK, [&](int first) {
		Worker& worker = workers[static_cast<std::size_t>(Spring::GetWorkerThreadNumber()) % workers.size()];
		for (int i = first; i < std::min(first + UNITS_PER_TASK, count); ++i) {
			PublishUnit(active[static_cast<std::size_t>(i)], frame, worker);
		}
	});
	PieceCounts frameCounts;
	for (const Worker& worker: workers) {
		frameCounts.Add(worker.counts);
		created.insert(created.end(), worker.untracked.begin(), worker.untracked.end());
	}
	stats.compareSeconds += SecondsSince(compareStart);

	records = frameCounts.records;
	units = emptied + frameCounts.units;
	stats.counts.Add(frameCounts);
	const std::uint32_t full = (pool.RecordsInUse() + trackedCount) * RECORD_BYTES;
	stats.unitsLive += active.size();
	stats.bytesPerFrame.push_back(records * RECORD_BYTES + units * DIRECTORY_ENTRY_BYTES);
	stats.fullBytesSum += full;
	stats.fullBytesMax = std::max(stats.fullBytesMax, full);
}

// Empties the entries of the units deleted since the last frame; returns how many.
std::uint32_t UnitPieces::EmptyRemoved()
{
	std::uint32_t emptied = 0;
	for (const std::uint32_t id: removed) {
		if (id < tracked.size() && tracked[id] != 0) {
			pool.Remove(id);
			trackedCount -= tracked[id] == 1 ? 1 : 0;
			tracked[id] = 0;
			++emptied;
		}
	}
	removed.clear();
	return emptied;
}

// New units get their records here, on the simulation thread.
void UnitPieces::TrackCreated(int frame)
{
	for (const std::uint32_t id: created) {
		if (Spring::ValidUnitID(static_cast<int>(id)))
			Track(static_cast<int>(id), frame);
	}
	created.clear();
}

// Gives a unit seen for the first time its records (on the simulation thread);
// false if it has none.
bool UnitPieces::Track(int unit, int frame)
{
	const auto id = static_cast<std::uint32_t>(unit);
	if (id >= tracked.size())
		return false;
	if (tracked[id] == 0) {
		const std::size_t count = Spring::GetUnitPieceCount(unit);
		const bool fits = count <= std::numeric_limits<std::uint16_t>::max();
		const auto n = static_cast<std::uint16_t>(fits ? count : 0);
		const bool room = pool.Add(id, static_cast<std::uint16_t>(Spring::GetUnitDefID(unit)), n, frame) && n > 0;
		tracked[id] = room ? 1 : 2;
		trackedCount += room ? 1 : 0;
		stats.noRoom += room || count == 0 ? 0 : 1;
		if (room)
			stats.unsupported += static_cast<std::uint32_t>(Spring::GetUnitPiecesUnsupported(unit));
		if (room) {
			const std::uint32_t first = pool.FirstRecord(id);
			raw.resize(std::max<std::size_t>(raw.size(), first + n));
			// Bits no piece has (NaN, visibility 0xffffffff): every piece counts as changed.
			std::memset(&raw[first], 0xff, n * sizeof(Raw));
		}
	}
	return tracked[id] == 1;
}

// Compares a piece with what it was when last quantised; adds a change if its
// record differs.
void UnitPieces::Compare(const Spring::PieceScript& piece, std::uint32_t index, Raw& seen, const PieceRecord& current, Worker& worker) const
{
	Raw now;
	std::memcpy(now.position, &piece.translation, sizeof(now.position));
	std::memcpy(now.rotation, &piece.rotation, sizeof(now.rotation));
	now.visible = piece.visible ? 1 : 0;
	worker.counts.piecesCompared++;
	if (std::memcmp(&now, &seen, sizeof(Raw)) == 0)
		return;
	seen = now;
	const PieceRecord record = Quantise(TransformOf(piece));
	if (SameRecord(record, current))
		return;
	worker.counts.clamped += (record.flags & PIECE_CLAMPED) != 0 ? 1 : 0;
	worker.counts.blocked += piece.blocked ? 1 : 0;
	worker.changes.push_back({index, record});
}

// Every piece of a tracked unit; writes those whose record changed. Called by
// one worker thread per unit: it touches only that unit's entry, records and raw values.
// A unit that has no records yet (none should: UnitCreated brings them) is
// left for the next frame.
void UnitPieces::PublishUnit(int unit, int frame, Worker& worker)
{
	const auto id = static_cast<std::uint32_t>(unit);
	if (id >= tracked.size() || tracked[id] == 2)
		return;
	if (tracked[id] == 0) { // no UnitCreated seen for it: it gets its records with the next frame
		worker.untracked.push_back(id);
		return;
	}
	const std::span<const PieceRecord> current = pool.Records(id);
	Raw* seen = &raw[pool.FirstRecord(id)];
	worker.pieces.resize(std::min(current.size(), Spring::GetUnitPieceCount(unit)));
	Spring::GetUnitPieceScripts(unit, worker.pieces);
	worker.changes.clear();
	worker.counts.unitsCompared++;
	for (std::uint32_t i = 0; i < worker.pieces.size(); ++i)
		Compare(worker.pieces[i], i, seen[i], current[i], worker);
	pool.Write(id, frame, worker.changes);
	worker.counts.records += static_cast<std::uint32_t>(worker.changes.size());
	worker.counts.units += worker.changes.empty() ? 0 : 1;
}

void UnitPieces::LogSummary() const
{
	const auto& bytes = stats.bytesPerFrame;
	if (bytes.empty())
		return;
	const double frames = static_cast<double>(bytes.size());
	const ByteSummary b = Summarise(bytes);
	const PieceCounts& c = stats.counts;
	Spring::Echo("[RenderInterface] pieces: units compared per frame %.1f of %.1f live",
		static_cast<double>(c.unitsCompared) / frames, static_cast<double>(stats.unitsLive) / frames);
	Spring::Echo("[RenderInterface] pieces: per frame %.1f pieces compared on %zu threads; new units mean %.2f us, "
		"comparing mean %.2f us",
		static_cast<double>(c.piecesCompared) / frames, workers.size(), stats.trackSeconds * 1e6 / frames,
		stats.compareSeconds * 1e6 / frames);
	Spring::Echo("[RenderInterface] pieces: %zu frames, bytes per frame mean %.0f, p50 %u, p99 %u, max %u; "
		"all pieces every frame would be mean %.0f, max %u; %u records in use, %u clamped, %u units without room, %u blocked, %u unsupported",
		bytes.size(), b.mean, b.p50, b.p99, b.max, static_cast<double>(stats.fullBytesSum) / frames,
		stats.fullBytesMax, pool.RecordsInUse(), c.clamped, stats.noRoom, c.blocked, stats.unsupported);
}

} // namespace RenderInterface
