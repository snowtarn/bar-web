#include "RenderInterfaceFeed.h"

#include "RenderInterfaceCommands.h"
#include "RenderInterfaceGameStats.h"
#include "RenderInterfaceStats.h"
#include "RenderInterfaceTables.h"
#include "RenderInterfaceTeams.h"

#include "SpringGame.h"
#include "SpringMap.h"
#include "SpringTeams.h"
#include "SpringThreads.h"
#include "SpringUnits.h"
#include "SpringDefs.h"
#include "SpringLos.h"

#include <algorithm>

#ifdef __EMSCRIPTEN__
#include <emscripten/heap.h>
#endif

namespace RenderInterface {

namespace {

constexpr int TIMING_LOG_FRAMES = 1800;   // one line per minute of game time
constexpr int CAMERA_LOG_FRAMES = 300;    // at most one camera line per 10 s of game time
constexpr std::uint32_t PIECES_PER_UNIT = 8; // the pool's records per possible unit (BAR's mean is about 15 per type, but few units are alive at once)
constexpr std::uint32_t PROJECTILE_SLOTS = 16384; // projectiles in flight at once (an 8v8's peak: about 600)
constexpr std::uint32_t EVENT_RING_RECORDS = 65536; // events a reader may fall behind by
constexpr int UNITS_PER_TASK = 64; // unit records one worker thread writes at a time
constexpr int PARALLEL_UNITS = 512; // fewer units are written on the simulation thread
constexpr int PLAYER_FRAMES = 30; // players are compared once a second
constexpr std::uint32_t TERRAIN_LOG_RECORDS = 4096; // terrain rectangles a reader may fall behind by

void Copy3(float to[3], const Spring::Float3& from)
{
	to[0] = from.x;
	to[1] = from.y;
	to[2] = from.z;
}

Directions DirectionsOf(const Spring::UnitVectors& vectors)
{
	Directions d{};
	Copy3(d.right, vectors.right);
	Copy3(d.up, vectors.up);
	Copy3(d.front, vectors.front);
	return d;
}

float HealthFraction(const Spring::UnitHealth& health)
{
	return health.maxHealth > 0.0f ? health.health / health.maxHealth : 0.0f;
}

// What a unit's record says of its state beside its creation and end.
std::uint8_t StateFlags(int unit, bool beingBuilt, const Spring::UnitHealth& health)
{
	const bool stunned = health.maxHealth > 0.0f && health.paralyzeDamage > health.maxHealth;
	return static_cast<std::uint8_t>((beingBuilt ? FLAG_BEING_BUILT : 0) | (stunned ? FLAG_STUNNED : 0) |
		(Spring::GetUnitIsCloaked(unit) ? FLAG_CLOAKED : 0));
}

// The engine's linear memory in MiB (wasm); 0 natively.
double HeapMiB()
{
#ifdef __EMSCRIPTEN__
	return static_cast<double>(emscripten_get_heap_size()) / (1 << 20);
#else
	return 0.0;
#endif
}

double SecondsSince(std::chrono::steady_clock::time_point start)
{
	return std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
}

Side SideOf(int unit)
{
	return {Spring::GetUnitTeam(unit), Spring::GetUnitAllyTeam(unit)};
}

} // namespace

Feed::Feed()
	: orders(WriteOrdersOf)
{
}

void Feed::Allocate()
{
	const IconTypes icons = ReadIconTypes();
	const Spring::CornerHeights heights = Spring::GetCornerHeights();
	const auto maxUnits = static_cast<std::uint32_t>(Spring::GetMaxUnits());
	Dimensions dims{
		maxUnits,
		static_cast<std::uint32_t>(heights.width),
		static_cast<std::uint32_t>(heights.height),
		static_cast<float>(Spring::SQUARE_SIZE),
		UnitDefCount(),
		TeamCount(),
		maxUnits * PIECES_PER_UNIT,
		WeaponDefCount(),
		PROJECTILE_SLOTS,
		EVENT_RING_RECORDS,
		FeatureDefCount(),
		FeatureCapacity(),
		icons.Count(),
		maxUnits,
	};
	dims.playerCount = PlayerCount();
	dims.statisticsHistoryFrames = StatisticsHistoryFrames();
	dims.gameEventCapacity = GAME_EVENT_CAPACITY;
	dims.terrainChangeCapacity = TERRAIN_LOG_RECORDS;
	const auto soundsStart = std::chrono::steady_clock::now();
	DefinitionSounds definitionSounds = ReadDefinitionSounds();
	Spring::Echo("[RenderInterface] sound items and unit sound effects read in %.1f ms", SecondsSince(soundsStart) * 1e3);
	dims.soundItemCount = static_cast<std::uint32_t>(definitionSounds.items.Records().size());
	SetGridDimensions(dims);
	block = std::make_unique<Block>(dims);
	pieces = std::make_unique<UnitPieces>(*block);
	for (const int unit: Spring::GetAllUnits())
		builders.Added(unit); // those before the block; later ones come with UnitCreated
	shots = std::make_unique<Projectiles>(*block);
	sounds = std::make_unique<Sounds>(std::move(definitionSounds), *shots);
	sounds->PublishTable(*block);
	sounds->CaptureChannels();
	features = std::make_unique<Features>(*block);
	features->PublishAll(Spring::GetGameFrame());
	orientations = std::make_unique<OrientationCache>(dims.maxUnits);
	pendingFlags.resize(dims.maxUnits, 0);
	removed.reserve(dims.maxUnits);
	PublishTables(dims, icons);
	icons.Fill(block->BeginIconTypes());
	block->EndIconTypes();
	block->PublishMap(heights.heights.first(std::size_t(dims.heightmapWidth) * dims.heightmapHeight), MakeMapInfo(),
		MakeLighting(), MakeGround(), MakeWater());
	LogAllocation(dims);
}

// The definitions' and teams' tables, and the facts about them the call-ins need.
void Feed::PublishTables(const Dimensions& dims, const IconTypes& icons)
{
	const auto defs = block->BeginUnitDefs();
	FillUnitDefs(defs, icons);
	block->EndUnitDefs();
	modelKnown.resize(defs.size());
	techLevels.resize(defs.size());
	commanders.resize(defs.size());
	for (std::size_t i = 0; i < defs.size(); ++i) {
		modelKnown[i] = (defs[i].flags & DEF_MODEL_KNOWN) != 0;
		techLevels[i] = defs[i].techLevel;
		commanders[i] = (defs[i].flags & DEF_COMMANDER) != 0;
	}

	const auto teams = block->BeginTeams();
	for (std::size_t i = 0; i < teams.size(); ++i) {
		teams[i] = TeamRecordOf(static_cast<int>(i));
		teamColours.push_back(teams[i].colour);
	}
	block->EndTeams();
	teamStates.resize(teams.size());
	teamStatistics.resize(teams.size());
	gameLog = std::make_unique<GameLog>(static_cast<std::size_t>(Spring::GetAllyTeamCount()));
	players.resize(dims.playerCount);
	PublishPlayers(0);

	const auto weapons = block->BeginWeaponDefs();
	FillWeaponDefs(weapons);
	block->EndWeaponDefs();
	nuclearWeapons.resize(weapons.size());
	for (std::size_t i = 0; i < weapons.size(); ++i)
		nuclearWeapons[i] = (weapons[i].flags & WEAPON_NUCLEAR) != 0;
}

void Feed::LogAllocation(const Dimensions& dims) const
{
	Spring::Echo("[RenderInterface] layout v%u (live v%u) block at %p, %zu bytes, max units %u, heightmap %ux%u, %u unit definitions, %u teams, "
		"%u weapon definitions, %u projectile slots, %u event records, %u feature definitions, %u feature slots, "
		"%u icon types, %u players, line-of-sight grid %ux%u (%.0f elmos), %u sound items",
		LAYOUT_VERSION, LIVE_VERSION, static_cast<const void*>(block->Bytes().data()), block->Bytes().size(), dims.maxUnits,
		dims.heightmapWidth, dims.heightmapHeight, dims.unitDefCount, dims.teamCount, dims.weaponDefCount,
		dims.projectileCapacity, dims.eventCapacity, dims.featureDefCount, dims.featureCapacity, dims.iconTypeCount,
		dims.playerCount, dims.gridWidth, dims.gridHeight, dims.gridCellSize, dims.soundItemCount - 1);
	features->LogSummary();
}

void Feed::FeatureCreated(int feature)
{
	if (features != nullptr)
		features->Created(feature);
}

void Feed::FeatureDestroyed(int feature)
{
	if (features != nullptr)
		features->Destroyed(feature);
}

void Feed::FeatureMoved(int feature)
{
	if (features != nullptr)
		features->Moved(feature);
}

UnitRecord Feed::RecordOf(int unit, std::uint8_t flags)
{
	const Spring::UnitIsBeingBuilt built = Spring::GetUnitIsBeingBuilt(unit);
	const Spring::UnitHealth health = Spring::GetUnitHealth(unit);
	const Spring::Float3 position = Spring::GetUnitPosition(unit);
	UnitRecord record{};
	record.id = static_cast<std::uint32_t>(unit);
	record.unitDefId = static_cast<std::uint16_t>(Spring::GetUnitDefID(unit));
	record.team = static_cast<std::uint8_t>(Spring::GetUnitTeam(unit));
	record.flags = static_cast<std::uint8_t>(flags | StateFlags(unit, built.beingBuilt, health));
	record.x = position.x;
	record.y = position.y;
	record.z = position.z;
	const PackedOrientation q = orientations->Get(record.id, DirectionsOf(Spring::GetUnitVectors(unit)));
	std::copy(q.begin(), q.end(), record.orientation);
	record.health = PackFraction(HealthFraction(health));
	record.buildProgress = built.beingBuilt ? PackFraction(built.buildProgress) : PackFraction(1.0f);
	return record;
}

void Feed::ProjectileCreated(int projectile)
{
	if (shots != nullptr)
		shots->Created(projectile, Spring::GetGameFrame());
	if (gameLog == nullptr)
		return;
	const auto state = Spring::GetProjectile(projectile);
	if (!state || !state->weapon || state->weaponDefID < 0)
		return;
	const auto def = static_cast<std::size_t>(state->weaponDefID);
	if (def < nuclearWeapons.size() && nuclearWeapons[def])
		gameLog->NuclearLaunch(Spring::GetGameFrame(), {static_cast<int>(state->teamID), state->allyTeamID},
			static_cast<std::uint32_t>(def));
}

// An ally team's first finished unit of tech level 2, and of 3.
void Feed::UnitFinished(int unit)
{
	if (sounds != nullptr)
		sounds->UnitFinished(unit, Spring::GetGameFrame());
	const auto def = static_cast<std::size_t>(Spring::GetUnitDefID(unit));
	if (gameLog != nullptr && def < techLevels.size())
		gameLog->UnitFinished(Spring::GetGameFrame(), SideOf(unit), static_cast<std::uint32_t>(def), techLevels[def],
			static_cast<std::uint32_t>(unit));
}

// A commander's death.
void Feed::UnitDestroyed(int unit)
{
	if (sounds != nullptr)
		sounds->UnitDestroyed(unit);
	const auto def = static_cast<std::size_t>(Spring::GetUnitDefID(unit));
	if (gameLog != nullptr && def < commanders.size() && commanders[def])
		gameLog->CommanderDestroyed(Spring::GetGameFrame(), SideOf(unit), static_cast<std::uint32_t>(def),
			static_cast<std::uint32_t>(unit));
}

// A team out, and its ally team with it when it was the last.
void Feed::TeamDied(int team)
{
	if (gameLog == nullptr)
		return;
	const int allyTeam = Spring::GetTeamInfo(team).allyTeam;
	bool allOut = true;
	for (int other = 0; other < Spring::GetTeamCount(); ++other) {
		const Spring::TeamInfo info = Spring::GetTeamInfo(other);
		if (other != team && info.allyTeam == allyTeam && !info.isDead)
			allOut = false;
	}
	gameLog->TeamDied(Spring::GetGameFrame(), {team, allyTeam}, allOut);
}

void Feed::ProjectileDestroyed(int projectile)
{
	if (shots != nullptr)
		shots->Destroyed(projectile);
}

void Feed::Explosion(const Spring::Explosion& explosion)
{
	if (shots == nullptr)
		return;
	shots->Exploded(explosion, Spring::GetGameFrame());
	if (sounds != nullptr)
		sounds->Exploded(explosion, Spring::GetGameFrame());
}

void Feed::UnitCreated(int unit, bool byBuilder)
{
	if (sounds != nullptr)
		sounds->UnitCreated(unit, byBuilder, Spring::GetGameFrame());
	if (static_cast<std::size_t>(unit) >= pendingFlags.size())
		pendingFlags.resize(static_cast<std::size_t>(Spring::GetMaxUnits()), 0);
	pendingFlags[static_cast<std::size_t>(unit)] |= FLAG_CREATED;
	if (pieces != nullptr)
		pieces->Added(unit);
	builders.Added(unit);
}

void Feed::RenderUnitDestroyed(int unit)
{
	const auto id = static_cast<std::size_t>(unit);
	const std::uint8_t created = id < pendingFlags.size() ? pendingFlags[id] : 0;
	removed.push_back(RecordOf(unit, created | FLAG_DESTROYED));
	if (pieces != nullptr)
		pieces->Removed(unit);
	builders.Removed(unit);
	if (created != 0)
		pendingFlags[id] = 0;
}

void Feed::PublishFrame(int frame, std::chrono::steady_clock::time_point start)
{
	PublishTeamColours();
	const auto teamsStart = std::chrono::steady_clock::now();
	const std::uint32_t teamBytes = PublishTeamStates(frame) + PublishPlayers(frame) + PublishGameStatistics(frame);
	const auto viewStart = std::chrono::steady_clock::now();
	phases.teams += std::chrono::duration<double>(viewStart - teamsStart).count();
	// Pieces first: once a frame is published, the pool holds its pieces (or newer).
	std::uint32_t pieceRecords = 0;
	std::uint32_t pieceUnits = 0;
	const auto piecesStart = std::chrono::steady_clock::now();
	pieces->Publish(frame, pieceRecords, pieceUnits);
	sounds->PollActivation(frame); // its events go out with the shots'
	const auto shotsStart = std::chrono::steady_clock::now();
	phases.pieces += std::chrono::duration<double>(shotsStart - piecesStart).count();
	const ShotsWritten shotsWritten = shots->Publish(frame);
	const auto featuresStart = std::chrono::steady_clock::now();
	phases.shots += std::chrono::duration<double>(featuresStart - shotsStart).count();
	const std::uint32_t featureSlots = features->Publish(frame);
	const auto buildersStart = std::chrono::steady_clock::now();
	phases.features += std::chrono::duration<double>(buildersStart - featuresStart).count();
	const std::uint32_t builderCount = block->PublishBuilders(frame, builders.Collect());
	terrain.Publish(*block, frame, Spring::GetCornerHeights().heights.first(block->Heights().size()));
	const auto unitsStart = std::chrono::steady_clock::now();
	phases.builders += std::chrono::duration<double>(unitsStart - buildersStart).count();
	const std::uint32_t unitCount = WriteUnits(block->BeginFrame(frame));
	block->EndFrame(unitCount, {pieceRecords, pieceUnits, shotsWritten.slots});
	const auto viewPublishStart = std::chrono::steady_clock::now();
	phases.units += std::chrono::duration<double>(viewPublishStart - unitsStart).count();
	const std::uint64_t viewBytes = view.bytesWritten;
	view.Publish(*block, frame); // the units' flags were collected with their records
	phases.view += SecondsSince(viewPublishStart);
	feedBytes.push_back(sizeof(FrameSlotHeader) + unitCount * sizeof(UnitRecord) +
		(pieceRecords + pieceUnits) * sizeof(PieceRecord) + shotsWritten.Bytes() +
		featureSlots * (sizeof(FeatureRecord) + sizeof(EventRecord)) +
		sizeof(BuilderListHeader) + builderCount * sizeof(BuilderRecord) + teamBytes +
		static_cast<std::uint32_t>(view.bytesWritten - viewBytes));
	builderRecords += builderCount;
	maxBuilders = std::max(maxBuilders, builderCount);
	PollCamera(frame);

	const double seconds = SecondsSince(start);
	publishSeconds += seconds;
	maxPublishSeconds = std::max(maxPublishSeconds, seconds);
	if (++publishedFrames % TIMING_LOG_FRAMES == 0)
		LogTiming("frame");
}

void Feed::Poll()
{
	const int frame = Spring::GetGameFrame();
	ViewRequest viewRequest{};
	if (block->ReadNewViewRequest(viewRequest))
		view.ApplyRequest(*block, viewRequest, frame);
	details.Poll(*block, frame);
	orders.Poll(*block, frame);
}

void Feed::GameOver()
{
	LogTiming("game over");
	if (sounds != nullptr)
		sounds->LogPlays();
}

// The first unit of a definition brings its model: publish its size and textures.
void Feed::PublishModel(int unit)
{
	const int def = Spring::GetUnitDefID(unit);
	const auto id = static_cast<std::size_t>(def);
	if (id >= modelKnown.size() || modelKnown[id])
		return;
	const auto model = Spring::GetUnitDefModel(def);
	if (!model)
		return;
	FillModel(block->BeginUnitDefs()[id], *model);
	block->EndUnitDefs();
	modelKnown[id] = true;
}

// Team colours can be changed by Lua (BAR sets its own palette): republish them.
void Feed::PublishTeamColours()
{
	bool changed = false;
	for (std::size_t i = 0; i < teamColours.size(); ++i)
		changed = changed || TeamColour(static_cast<int>(i)) != teamColours[i];
	if (!changed)
		return;
	const auto teams = block->BeginTeams();
	for (std::size_t i = 0; i < teams.size(); ++i)
		teams[i].colour = teamColours[i] = TeamColour(static_cast<int>(i));
	block->EndTeams();
}

// The teams' resources and status; returns the bytes written (0: unchanged).
std::uint32_t Feed::PublishTeamStates(int frame)
{
	for (std::size_t i = 0; i < teamStates.size(); ++i)
		teamStates[i] = TeamStateOf(static_cast<int>(i));
	const Spring::Float3 wind = Spring::GetWind();
	if (!block->PublishTeamStates(frame, teamStates, {wind.x, wind.y, wind.z}))
		return 0;
	return static_cast<std::uint32_t>(sizeof(TeamStateHeader) + teamStates.size() * sizeof(TeamStateRecord));
}

// The teams' running statistics once a second (when one changed) and the game
// events since the last frame. Returns the bytes written.
std::uint32_t Feed::PublishGameStatistics(int frame)
{
	const std::uint32_t events = gameLog->Publish(*block) * sizeof(GameEventRecord);
	if (frame % STATISTICS_FRAMES != 0)
		return events;
	for (std::size_t i = 0; i < teamStatistics.size(); ++i)
		teamStatistics[i] = StatisticsOf(static_cast<int>(i));
	if (!block->PublishTeamStatistics(frame, teamStatistics))
		return events;
	return events + static_cast<std::uint32_t>(sizeof(TeamStatisticsHeader) + teamStatistics.size() * sizeof(TeamStatisticsRecord));
}

// The players, compared once a second.
std::uint32_t Feed::PublishPlayers(int frame)
{
	if (frame % PLAYER_FRAMES != 0)
		return 0;
	for (std::size_t i = 0; i < players.size(); ++i)
		players[i] = PlayerRecordOf(static_cast<int>(i));
	if (!block->PublishPlayers(players))
		return 0;
	return static_cast<std::uint32_t>(sizeof(TableHeader) + players.size() * sizeof(PlayerRecord));
}

// Every live unit (dying ones included, until they are deleted), then the units
// deleted since the last frame. The records are made on the engine's worker
// threads (idle while GameFramePost runs), each unit's by one task: its record,
// its pending flags and its orientation cache entry are touched by that task
// only. New models are published first, on this thread (they change a table).
std::uint32_t Feed::WriteUnits(std::span<UnitRecord> records)
{
	const std::vector<int> active = Spring::GetAllUnits();
	const int count = static_cast<int>(std::min(active.size(), records.size()));
	for (int i = 0; i < count; ++i)
		PublishModel(active[static_cast<std::size_t>(i)]);
	const bool viewing = view.AllyTeam() != NO_ALLY_TEAM;
	if (viewing)
		view.Begin(static_cast<std::size_t>(count));
	const auto write = [&](int first, int end) {
		for (int i = first; i < end; ++i) {
			const int unit = active[static_cast<std::size_t>(i)];
			records[static_cast<std::size_t>(i)] = RecordOf(unit, pendingFlags[static_cast<std::size_t>(unit)]);
			pendingFlags[static_cast<std::size_t>(unit)] = 0;
			if (viewing)
				view.Collect(static_cast<std::size_t>(i), unit);
		}
	};
	if (count < PARALLEL_UNITS)
		write(0, count); // waking the workers costs more than a few hundred records
	else
		Spring::ForEachInParallel(0, count, UNITS_PER_TASK, [&](int first) { write(first, std::min(first + UNITS_PER_TASK, count)); });
	std::uint32_t n = static_cast<std::uint32_t>(count);
	for (const UnitRecord& record: removed) {
		if (n == records.size())
			break;
		records[n++] = record;
	}
	removed.clear();
	return n;
}

void Feed::PollCamera(int frame)
{
	CameraRecord camera{};
	if (!block->ReadNewCamera(camera))
		return;
	block->EchoCamera(camera, frame);
	++camerasRead;
	if (lastCameraLogFrame >= 0 && frame - lastCameraLogFrame < CAMERA_LOG_FRAMES)
		return;
	lastCameraLogFrame = frame;
	Spring::Echo("[RenderInterface] frame %d camera #%u (sequence %u): position (%.1f, %.1f, %.1f) target (%.1f, %.1f, %.1f) fov %.3f",
		frame, camerasRead, camera.sequence, camera.position[0], camera.position[1], camera.position[2],
		camera.target[0], camera.target[1], camera.target[2], camera.fovY);
}

void Feed::LogTiming(const char* when)
{
	const double meanUs = publishedFrames > 0 ? publishSeconds * 1e6 / static_cast<double>(publishedFrames) : 0.0;
	Spring::Echo("[RenderInterface] %s: %llu frames published, mean %.2f us, max %.2f us, total %.3f s, %u cameras read, heap %.0f MiB",
		when, static_cast<unsigned long long>(publishedFrames), meanUs, maxPublishSeconds * 1e6, publishSeconds, camerasRead,
		HeapMiB());
	const double frames = static_cast<double>(std::max<std::uint64_t>(publishedFrames, 1));
	Spring::Echo("[RenderInterface] %s: phases per frame: pieces %.2f us, shots %.2f us, features %.2f us, builders %.2f us, "
		"units %.2f us, teams %.2f us, view %.2f us", when, phases.pieces * 1e6 / frames, phases.shots * 1e6 / frames,
		phases.features * 1e6 / frames, phases.builders * 1e6 / frames, phases.units * 1e6 / frames,
		phases.teams * 1e6 / frames, phases.view * 1e6 / frames);
	Spring::Echo("[RenderInterface] %s: view of ally team %d: %u grids made, mean %.2f us each, %llu bytes written; %u details answers",
		when, view.AllyTeam(), view.gridsMade, view.gridsMade > 0 ? view.gridSeconds * 1e6 / view.gridsMade : 0.0,
		static_cast<unsigned long long>(view.bytesWritten), details.answers);
	Spring::Echo("[RenderInterface] %s: builders at work per frame: mean %.1f, max %u", when,
		static_cast<double>(builderRecords) / frames, maxBuilders);
	const ByteSummary feed = Summarise(feedBytes);
	Spring::Echo("[RenderInterface] %s: the whole feed (frame slot, pieces, shots, features, builders) per frame: mean %.0f, p50 %u, p99 %u, max %u bytes",
		when, feed.mean, feed.p50, feed.p99, feed.max);
	if (pieces != nullptr)
		pieces->LogSummary();
	if (shots != nullptr)
		shots->LogSummary();
	if (features != nullptr)
		features->LogSummary();
	if (sounds != nullptr)
		sounds->LogSummary();
	if (orientations != nullptr)
		Spring::Echo("[RenderInterface] %s: unit orientations converted %llu times", when,
			static_cast<unsigned long long>(orientations->Conversions()));
}

} // namespace RenderInterface
