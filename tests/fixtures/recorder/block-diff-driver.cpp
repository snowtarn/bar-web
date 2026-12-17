// Test driver for engine/recorder/RecorderBlockDiff.cpp, built natively with the
// render interface's block writer. It publishes frames into a small block the
// way the exporter does, collects each frame's patches, applies them to a zeroed
// copy and prints, per frame, the record's size and every region a renderer
// reads that differs between the block and the copy.
//   block-diff-driver frames   four frames: everything new, changes, nothing new, a terrain change
//   block-diff-driver header   the raw file's header words
//   block-diff-driver tracks   the track entries of view flags, grids, radar errors and details
//   block-diff-driver sink F   writes the raw header through the sink for F, twice (truncated in between)

#include "RecorderBlockDiff.h"
#include "RecorderSink.h"
#include "RecorderTracks.h"

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceFeatureTable.h"
#include "RenderInterfaceOrientation.h"
#include "RenderInterfacePieces.h"
#include "RenderInterfaceShots.h"
#include "RenderInterfaceTerrain.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include <fcntl.h>
#include <unistd.h>

using namespace RenderInterface;

namespace {

const Dimensions SMALL{4, 3, 2, 8.0f, 3, 2, 8, 2, 4, 8, 3, 4, 2, 4, 2, 2, 2, 64.0f, 0, 0, 0, 4};

std::uint32_t WordAt(const std::uint8_t* bytes, std::size_t at)
{
	std::uint32_t value = 0;
	std::memcpy(&value, bytes + at, 4);
	return value;
}

// Applies one frame record's patches to `copy`; returns the patch count.
std::uint32_t Apply(const std::vector<std::uint8_t>& record, std::vector<std::uint8_t>& copy)
{
	const std::uint32_t patches = WordAt(record.data(), 8);
	if (WordAt(record.data(), 0) != record.size() || WordAt(record.data(), 12) != 0)
		std::printf("record of %zu bytes says %u, with %u tracks\n", record.size(), WordAt(record.data(), 0),
			WordAt(record.data(), 12));
	std::size_t at = Recorder::FRAME_HEADER_BYTES;
	for (std::uint32_t p = 0; p < patches; ++p) {
		const std::uint32_t offset = WordAt(record.data(), at);
		const std::uint32_t length = WordAt(record.data(), at + 4);
		std::memcpy(copy.data() + offset, record.data() + at + Recorder::PATCH_HEADER_BYTES, length);
		at += Recorder::PATCH_HEADER_BYTES + length;
	}
	return patches;
}

struct Comparison {
	const std::uint8_t* block;
	const std::uint8_t* copy;
	std::string differing;

	void Region(const char* name, std::size_t offset, std::size_t length)
	{
		if (std::memcmp(block + offset, copy + offset, length) != 0)
			differing += std::string(differing.empty() ? "" : ", ") + name;
	}
};

std::size_t TableBytes(const std::uint8_t* b, std::uint32_t offset)
{
	return WordAt(b, offset + 12) + std::size_t(WordAt(b, offset + 4)) * WordAt(b, offset + 8);
}

// The regions a renderer reads after the latest frame.
std::string Differences(const Block& block, const std::vector<std::uint8_t>& copy)
{
	const auto* b = reinterpret_cast<const std::uint8_t*>(block.Bytes().data());
	const Header& h = *reinterpret_cast<const Header*>(b);
	Comparison c{b, copy.data(), {}};
	c.Region("header", 0, sizeof(Header));
	c.Region("map", h.mapInfoOffset, sizeof(MapInfoRecord));
	c.Region("lighting", h.lightingOffset, sizeof(LightingRecord));
	c.Region("heights", h.heightmapOffset, std::size_t(h.heightmapWidth) * h.heightmapHeight * 4);
	c.Region("unit definitions", h.unitDefsOffset, TableBytes(b, h.unitDefsOffset));
	c.Region("teams", h.teamsOffset, TableBytes(b, h.teamsOffset));
	c.Region("weapon definitions", h.weaponDefsOffset, TableBytes(b, h.weaponDefsOffset));
	c.Region("feature definitions", h.featureDefsOffset, TableBytes(b, h.featureDefsOffset));
	c.Region("icon types", h.iconTypesOffset, TableBytes(b, h.iconTypesOffset));
	c.Region("ground", h.groundOffset, sizeof(GroundRecord));
	c.Region("view status", h.viewOffset, sizeof(ViewStatus));
	c.Region("builders", h.buildersOffset, sizeof(BuilderListHeader) + WordAt(b, h.buildersOffset + 8) * sizeof(BuilderRecord));
	c.Region("team states", h.teamStatesOffset, sizeof(TeamStateHeader) + WordAt(b, h.teamStatesOffset + 8) * sizeof(TeamStateRecord));
	c.Region("players", h.playersOffset, TableBytes(b, h.playersOffset));
	const std::uint32_t slot = h.frameSlotOffset + ((h.publishCount - 1) % h.frameSlotCount) * h.frameSlotBytes;
	const auto& frame = *reinterpret_cast<const FrameSlotHeader*>(b + slot);
	c.Region("slot", slot, frame.recordsOffset + std::size_t(frame.unitCount) * sizeof(UnitRecord));
	for (std::uint32_t r = 0; r < frame.unitCount; ++r) {
		const auto& unit = *reinterpret_cast<const UnitRecord*>(b + slot + frame.recordsOffset + r * sizeof(UnitRecord));
		const std::uint32_t at = h.pieceDirectoryOffset + unit.id * sizeof(PieceDirectoryEntry);
		const auto& entry = *reinterpret_cast<const PieceDirectoryEntry*>(b + at);
		c.Region("piece entry", at, sizeof(PieceDirectoryEntry));
		c.Region("pieces", h.piecePoolOffset + entry.firstRecord * sizeof(PieceRecord), entry.pieceCount * sizeof(PieceRecord));
	}
	const ProjectileTableHeader& shots = block.ProjectileHeader();
	c.Region("projectiles", h.projectilesOffset, shots.recordsOffset + std::size_t(shots.slotsInUse) * shots.recordBytes);
	const EventRingHeader& ring = block.EventHeader();
	c.Region("events", h.eventsOffset, ring.recordsOffset + std::size_t(std::min(ring.written, ring.capacity)) * ring.recordBytes);
	const FeatureTableHeader& features = block.FeatureHeader();
	c.Region("features", h.featuresOffset, features.recordsOffset + std::size_t(features.capacity) * features.recordBytes);
	return c.differing.empty() ? "none" : c.differing;
}

UnitRecord Unit(std::uint32_t id, std::uint16_t def, std::uint8_t flags, float x)
{
	UnitRecord record{id, def, 0, flags, x, 10.0f, 16.0f, {0, 0, 0, 32767}, PackFraction(1.0f), PackFraction(1.0f)};
	return record;
}

ProjectileRecord Shot(std::uint32_t id, std::int32_t frame, float x)
{
	ProjectileRecord r{};
	r.frame = frame;
	r.id = id;
	r.kind = static_cast<std::uint8_t>(ShotKind::Cannon);
	r.position[0] = x;
	r.velocity[0] = 2.0f;
	r.createdFrame = frame;
	return r;
}

EventRecord Explosion(std::int32_t frame, float x)
{
	EventRecord e{};
	e.frame = frame;
	e.type = static_cast<std::uint8_t>(EventType::Explosion);
	e.position[0] = x;
	e.radius = 24.0f;
	e.unitId = NO_UNIT;
	return e;
}

FeatureRecord Wreck(std::int32_t frame, float x)
{
	return FeatureRecord{0, frame, 1, 0, 0, {x, 0.0f, 0.0f}, {0, 0, 0, 32767}};
}

struct World {
	Block block{SMALL};
	PiecePool pool{block};
	ProjectileTable shots{block};
	EventRing ring{block};
	FeatureTable features{block};
	std::vector<std::uint8_t> copy = std::vector<std::uint8_t>(block.Bytes().size(), 0);
};

void Setup(World& w)
{
	const auto defs = w.block.BeginUnitDefs();
	defs[1].id = 1;
	defs[1].flags = DEF_PRESENT;
	w.block.EndUnitDefs();
	const auto teams = w.block.BeginTeams();
	teams[0].flags = TEAM_PRESENT;
	w.block.EndTeams();
	w.features.Write(2, Wreck(0, 16.0f)); // there before the first frame: no event
	w.features.EndFrame();
	const float heights[] = {-10.0f, 10.0f, 20.0f, 30.0f, 40.0f, 50.0f};
	GroundRecord ground{};
	ground.splatScales[0] = 0.25f;
	w.block.PublishMap(heights, MapInfoRecord{}, LightingRecord{}, ground);
	const PlayerRecord players[] = {{0, 0, PLAYER_PRESENT, 0.5f, 20, 1, {}, 0, {}}, {1, 1, PLAYER_PRESENT, 0.25f, 30, 2, {}, 0, {}}};
	w.block.PublishPlayers(players);
}

TeamStateRecord Team(float metal)
{
	TeamStateRecord state{};
	state.flags = TEAM_STATE_PRESENT;
	state.metal[0] = metal;
	return state;
}

// Frame 7: two units with pieces, a shot, an explosion, a new feature.
void Frame7(World& w)
{
	w.pool.Add(1, 1, 2, 7);
	w.pool.Add(3, 1, 1, 7);
	const PieceChange turned[] = {{1, PieceRecord{{0, 16, 0}, {0, 100, 0}, 0}}};
	w.pool.Write(1, 7, turned);
	w.shots.Add(Shot(21, 7, 8.0f));
	w.shots.EndFrame();
	w.features.Write(0, Wreck(7, 8.0f));
	w.features.EndFrame();
	const EventRecord events[] = {Explosion(7, 4.0f), FeatureEvent(0, w.features.Slot(0), FEATURE_EVENT_CREATED)};
	w.ring.Publish(events);
	const BuilderRecord builders[] = {{1, 1, BUILD_TARGET_UNIT, 0, 0, {}, 3, {24.0f, 0.0f, 16.0f}, 8.0f}};
	w.block.PublishBuilders(7, builders);
	const TeamStateRecord states[] = {Team(100.0f), Team(200.0f)};
	w.block.PublishTeamStates(7, states);
	auto records = w.block.BeginFrame(7);
	records[0] = Unit(1, 1, FLAG_CREATED, 8.0f);
	records[1] = Unit(3, 1, FLAG_CREATED, 24.0f);
	w.block.EndFrame(2);
}

// Frame 8: unit 1's pieces change, the shot goes, a second one comes, the
// team table changes, the feature is removed.
void Frame8(World& w)
{
	const PieceChange turned[] = {{0, PieceRecord{{0, 0, 0}, {0, 0, 200}, 0}}};
	w.pool.Write(1, 8, turned);
	w.shots.Remove(0);
	w.shots.Add(Shot(22, 8, 12.0f));
	w.shots.EndFrame();
	w.block.BeginTeams()[0].colour = 0xff00ff00u;
	w.block.EndTeams();
	w.features.Remove(0, 8);
	w.features.EndFrame();
	const EventRecord events[] = {FeatureEvent(0, w.features.Slot(0), FEATURE_EVENT_REMOVED)};
	w.ring.Publish(events);
	const TeamStateRecord states[] = {Team(90.0f), Team(200.0f)};
	w.block.PublishTeamStates(8, states);
	auto records = w.block.BeginFrame(8);
	records[0] = Unit(1, 1, 0, 9.0f);
	records[1] = Unit(3, 1, 0, 24.0f);
	w.block.EndFrame(2);
}

// Frame 9: the units move; nothing else changes.
void Frame9(World& w)
{
	w.shots.EndFrame();
	w.features.EndFrame();
	w.ring.Publish({});
	auto records = w.block.BeginFrame(9);
	records[0] = Unit(1, 1, 0, 10.0f);
	records[1] = Unit(3, 1, 0, 24.0f);
	w.block.EndFrame(2);
}

// Frame 10: a crater in the middle column; the units stay.
void Frame10(World& w)
{
	w.shots.EndFrame();
	w.features.EndFrame();
	w.ring.Publish({});
	const float heights[] = {-10.0f, 4.0f, 20.0f, 30.0f, 24.0f, 50.0f};
	TerrainLog terrain;
	terrain.Changed(1, 0, 1, 1);
	terrain.Publish(w.block, 10, heights);
	auto records = w.block.BeginFrame(10);
	records[0] = Unit(1, 1, 0, 10.0f);
	records[1] = Unit(3, 1, 0, 24.0f);
	w.block.EndFrame(2);
}

void Report(World& w, Recorder::BlockDiff& diff)
{
	std::vector<std::uint8_t> record;
	Recorder::FrameRecord frame(record);
	frame.Finish(diff.Collect(frame));
	const std::uint32_t patches = Apply(record, w.copy);
	std::printf("frame %d: %u patches, %zu bytes, differing: %s\n", static_cast<std::int32_t>(WordAt(record.data(), 4)),
		patches, record.size(), Differences(w.block, w.copy).c_str());
}

int PrintFrames()
{
	World w;
	Setup(w);
	Frame7(w);
	Recorder::BlockDiff diff(w.block.Bytes());
	Report(w, diff);
	Frame8(w);
	Report(w, diff);
	Frame9(w);
	Report(w, diff);
	Frame10(w);
	Report(w, diff);
	return 0;
}

// The track entries of a record, one line each: kind, key, then the entry's words.
void PrintTracks(const std::vector<std::uint8_t>& record)
{
	std::size_t at = Recorder::FRAME_HEADER_BYTES;
	for (std::uint32_t p = 0; p < WordAt(record.data(), 8); ++p)
		at += Recorder::PATCH_HEADER_BYTES + WordAt(record.data(), at + 4);
	for (std::uint32_t t = 0; t < WordAt(record.data(), 12); ++t) {
		const std::uint32_t bytes = WordAt(record.data(), at + 8);
		std::printf("track %u key %u, %u bytes:", WordAt(record.data(), at), WordAt(record.data(), at + 4), bytes);
		for (std::uint32_t k = 0; k + 4 <= bytes && k < 32; k += 4)
			std::printf(" %u", WordAt(record.data(), at + Recorder::TRACK_HEADER_BYTES + k));
		std::printf("\n");
		at += Recorder::TRACK_HEADER_BYTES + ((bytes + 3) & ~3u);
	}
	std::printf("end of record: %s\n", at == record.size() ? "yes" : "no");
}

// A unit's details with `commands` queued and `rally` rally orders after them.
DetailsAnswer Details(std::uint32_t id, float health, std::uint32_t commands, std::uint32_t rally = 0)
{
	DetailsAnswer answer{};
	answer.unitId = id;
	answer.status = static_cast<std::uint32_t>(DetailsStatus::Ok);
	answer.unitDefId = 1;
	answer.health = health;
	answer.commandsWritten = commands;
	answer.commandCount = commands;
	for (std::uint32_t c = 0; c < commands; ++c)
		answer.commands[c].id = -2;
	answer.rallyCount = rally;
	answer.rallyWritten = rally;
	for (std::uint32_t c = commands; c < commands + rally; ++c)
		answer.commands[c].id = 10;
	CopyString(answer.tooltip, "Fast Infantry Bot");
	return answer;
}

// Two frames of tracks: everything new, then only what changed (unit 3 also
// gets a rally order).
int PrintTrackFrames()
{
	Recorder::ViewTrack view(8, 2);
	Recorder::DetailsTrack details(8);
	const std::uint32_t ids[] = {1, 3};
	const std::uint8_t cells[] = {1, 0, 3, 0};
	const RadarErrorRecord contacts[] = {{3, {1.0f, 0.0f, 2.0f}}};
	for (int frame = 0; frame < 2; ++frame) {
		std::vector<std::uint8_t> record;
		Recorder::FrameRecord r(record);
		const std::uint8_t flags[] = {VIEW_LOS, static_cast<std::uint8_t>(frame == 0 ? VIEW_RADAR : VIEW_LOS)};
		view.Flags(r, 1, ids, flags);
		view.Grid(r, 1, cells);
		view.Radar(r, 1, frame == 0 ? std::span<const RadarErrorRecord>(contacts) : std::span<const RadarErrorRecord>());
		details.Unit(r, Details(1, 100.0f, 2));
		details.Unit(r, Details(3, frame == 0 ? 50.0f : 40.0f, 0, frame == 0 ? 0 : 1));
		r.Finish(frame);
		std::printf("frame %d: %u tracks\n", frame, r.Tracks());
		PrintTracks(record);
	}
	return 0;
}

int PrintHeader()
{
	const Block block(SMALL);
	const std::vector<std::uint8_t> header = Recorder::RawFileHeader(block.Bytes());
	std::printf("%zu bytes:", header.size());
	for (std::size_t at = 0; at < header.size(); at += 4)
		std::printf(" %x", WordAt(header.data(), at));
	std::printf("\n");
	return 0;
}

int WriteThroughSink(const char* path)
{
	const Block block(SMALL);
	const std::vector<std::uint8_t> header = Recorder::RawFileHeader(block.Bytes());
	for (int i = 0; i < 2; ++i) {
		auto sink = Recorder::OpenSink(path);
		if (!sink || !sink->Write(header))
			return 1;
	}
	std::printf("written %zu bytes\n", header.size());
	return 0;
}

// `chunks` chunks of STREAM_CHUNK bytes, numbered, through the sink for path: more than
// its queue holds, so that the writes wait for the writer thread.
constexpr std::size_t STREAM_CHUNK = 4 << 20;

int WriteStream(const char* path, int chunks)
{
	auto sink = Recorder::OpenSink(path);
	if (!sink)
		return 1;
	std::vector<std::uint8_t> chunk(STREAM_CHUNK);
	for (int k = 0; k < chunks; ++k) {
		for (std::size_t i = 0; i < chunk.size(); ++i)
			chunk[i] = static_cast<std::uint8_t>((k * 7 + i) % 251);
		if (!sink->Write(chunk)) {
			std::printf("write %d failed: %s\n", k + 1, sink->Error().c_str());
			return 3;
		}
	}
	std::printf("written %zu bytes\n", chunks * STREAM_CHUNK);
	return 0;
}

// The buffer size of the FIFO at path once the sink has opened it (a reader holds it open).
int PrintPipeSize(const char* path)
{
	const int reader = ::open(path, O_RDONLY | O_NONBLOCK);
	if (reader < 0)
		return 1;
	auto sink = Recorder::OpenSink(path);
	if (!sink)
		return 1;
	std::printf("pipe %d bytes\n", ::fcntl(reader, F_GETPIPE_SZ));
	::close(reader);
	return 0;
}

} // namespace

int main(int argc, char** argv)
{
	const std::string command = argc > 1 ? argv[1] : "";
	if (command == "frames")
		return PrintFrames();
	if (command == "header")
		return PrintHeader();
	if (command == "tracks")
		return PrintTrackFrames();
	if (command == "sink" && argc > 2)
		return WriteThroughSink(argv[2]);
	if (command == "pipe-size" && argc > 2)
		return PrintPipeSize(argv[2]);
	if (command == "stream" && argc > 3)
		return WriteStream(argv[2], std::atoi(argv[3]));
	std::fprintf(stderr, "usage: block-diff-driver frames|header|tracks|sink <file>|pipe-size <fifo>|stream <file> <chunks>\n");
	return 2;
}
