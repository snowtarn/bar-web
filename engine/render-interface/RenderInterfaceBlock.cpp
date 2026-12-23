#include "RenderInterfaceBlock.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstring>
#include <new>

namespace RenderInterface {

namespace {

// A record written by the other side, whose first word is its sequence: copied
// word by word if it is complete and newer than `last`.
template <class T> bool ReadNew(T& from, T& to, std::uint32_t& last)
{
	std::uint32_t* in = WordsOf(from);
	const std::uint32_t before = LoadAcquire(in[0]);
	if ((before & 1) != 0 || before == last)
		return false;
	std::uint32_t words[sizeof(T) / 4];
	words[0] = before;
	for (std::size_t i = 1; i < sizeof(T) / 4; ++i)
		words[i] = LoadRelaxed(in[i]);
	std::atomic_thread_fence(std::memory_order_acquire);
	if (LoadRelaxed(in[0]) != before)
		return false; // torn: written meanwhile; take the next one
	std::memcpy(&to, words, sizeof(T));
	last = before;
	return true;
}

// A record we write, whose first word is its sequence: everything else from `value`.
template <class T> void WriteLocked(T& to, const T& value)
{
	std::uint32_t words[sizeof(T) / 4];
	std::memcpy(words, &value, sizeof(T));
	std::uint32_t* out = WordsOf(to);
	BeginWrite(out[0]);
	for (std::size_t i = 1; i < sizeof(T) / 4; ++i)
		StoreRelaxed(out[i], words[i]);
	EndWrite(out[0]);
}

// Copies `bytes` (a multiple of 4) word by word, as a reader may read them meanwhile.
void StoreWords(void* to, const void* from, std::size_t bytes)
{
	auto* out = static_cast<std::uint32_t*>(to);
	const auto* in = static_cast<const std::uint32_t*>(from);
	for (std::size_t i = 0; i < bytes / 4; ++i)
		StoreRelaxed(out[i], in[i]);
}

} // namespace

bool CopyString(std::span<char> field, const std::string& value)
{
	std::fill(field.begin(), field.end(), '\0');
	const std::size_t n = std::min(value.size(), field.size() - 1);
	std::copy_n(value.begin(), n, field.begin());
	return n == value.size();
}

Header MakeHeader(const Dimensions& dims)
{
	Header h{};
	SetRegionOffsets(h, PlaceRegions(dims));
	h.magic = MAGIC;
	h.version = LAYOUT_VERSION;
	h.headerBytes = sizeof(Header);
	h.state = static_cast<std::uint32_t>(State::Empty);
	h.maxUnits = dims.maxUnits;
	h.unitRecordBytes = sizeof(UnitRecord);
	h.frameSlotCount = FRAME_SLOTS;
	h.frameSlotCapacity = SLOT_RECORDS_PER_UNIT * dims.maxUnits;
	h.publishCount = 0;
	h.heightmapWidth = dims.heightmapWidth;
	h.heightmapHeight = dims.heightmapHeight;
	h.squareSize = dims.squareSize;
	h.piecePoolCapacity = dims.pieceCapacity;
	h.pieceRecordBytes = sizeof(PieceRecord);
	return h;
}

void Block::AlignedDelete::operator()(std::byte* p) const
{
	::operator delete[](p, std::align_val_t(REGION_ALIGNMENT));
}

Block::Block(const Dimensions& dims)
{
	const Header h = MakeHeader(dims);
	size = h.blockBytes;
	unitDefsOffset = h.unitDefsOffset;
	teamsOffset = h.teamsOffset;
	memory.reset(static_cast<std::byte*>(::operator new[](size, std::align_val_t(REGION_ALIGNMENT))));
	std::memset(memory.get(), 0, size);
	std::memcpy(memory.get(), &h, sizeof(h));
	for (std::uint32_t i = 0; i < FRAME_SLOTS; ++i)
		slot(i).recordsOffset = sizeof(FrameSlotHeader);
	record<TableHeader>(unitDefsOffset) = {0, dims.unitDefCount, sizeof(UnitDefRecord), sizeof(TableHeader)};
	record<TableHeader>(teamsOffset) = {0, dims.teamCount, sizeof(TeamRecord), sizeof(TableHeader)};
	record<TableHeader>(h.weaponDefsOffset) = {0, dims.weaponDefCount, sizeof(WeaponDefRecord), sizeof(TableHeader)};
	ProjectileTableHeader& projectiles = record<ProjectileTableHeader>(h.projectilesOffset);
	projectiles.capacity = dims.projectileCapacity;
	projectiles.recordBytes = sizeof(ProjectileRecord);
	projectiles.recordsOffset = sizeof(ProjectileTableHeader);
	EventRingHeader& events = record<EventRingHeader>(h.eventsOffset);
	events.capacity = dims.eventCapacity;
	events.recordBytes = sizeof(EventRecord);
	events.recordsOffset = sizeof(EventRingHeader);
	record<TableHeader>(h.featureDefsOffset) = {0, dims.featureDefCount, sizeof(FeatureDefRecord), sizeof(TableHeader)};
	FeatureTableHeader& features = record<FeatureTableHeader>(h.featuresOffset);
	features.capacity = dims.featureCapacity;
	features.recordBytes = sizeof(FeatureRecord);
	features.recordsOffset = sizeof(FeatureTableHeader);
	record<TableHeader>(h.iconTypesOffset) = {0, dims.iconTypeCount, sizeof(IconTypeRecord), sizeof(TableHeader)};
	record<TableHeader>(h.soundItemsOffset) = {0, dims.soundItemCount, sizeof(SoundItemRecord), sizeof(TableHeader)};
	BuilderListHeader& builders = record<BuilderListHeader>(h.buildersOffset);
	builders.frame = -1;
	builders.capacity = dims.builderCapacity;
	builders.recordBytes = sizeof(BuilderRecord);
	builders.recordsOffset = sizeof(BuilderListHeader);
	TeamStateHeader& states = record<TeamStateHeader>(h.teamStatesOffset);
	states.frame = -1;
	states.count = dims.teamCount;
	states.recordBytes = sizeof(TeamStateRecord);
	states.recordsOffset = sizeof(TeamStateHeader);
	record<TableHeader>(h.playersOffset) = {0, dims.playerCount, sizeof(PlayerRecord), sizeof(TableHeader)};
	record<ViewRequest>(h.viewRequestOffset).allyTeam = NO_ALLY_TEAM;
	const Regions regions = PlaceRegions(dims);
	ViewStatus& view = record<ViewStatus>(h.viewOffset);
	view.allyTeam = NO_ALLY_TEAM;
	view.sinceFrame = -1;
	view.unitFlagsOffset = regions.viewUnitFlags - regions.view;
	view.unitFlagsCapacity = dims.maxUnits;
	view.gridOffset = regions.viewGrid - regions.view;
	view.gridWidth = dims.gridWidth;
	view.gridHeight = dims.gridHeight;
	view.gridCellSize = dims.gridCellSize;
	view.radarOffset = regions.viewRadar - regions.view;
	view.radarCapacity = dims.maxUnits;
	for (const std::uint32_t part: {view.unitFlagsOffset, view.gridOffset, view.radarOffset})
		record<ViewPartHeader>(h.viewOffset + part) = {0, -1, NO_ALLY_TEAM, 0};
	record<DetailsRequest>(h.detailsRequestOffset).unitId = NO_UNIT;
	DetailsAnswer& details = record<DetailsAnswer>(h.detailsOffset);
	details.commandsOffset = offsetof(DetailsAnswer, commands);
	details.commandBytes = sizeof(CommandRecord);
	OrdersAnswer& orders = record<OrdersAnswer>(h.ordersOffset);
	orders.poolOffset = offsetof(OrdersAnswer, pool);
	orders.poolCapacity = ORDER_POOL_RECORDS;
	orders.commandBytes = sizeof(CommandRecord);
	TeamStatisticsHeader& statistics = record<TeamStatisticsHeader>(h.teamStatisticsOffset);
	statistics.frame = -1;
	statistics.count = dims.teamCount;
	statistics.recordBytes = sizeof(TeamStatisticsRecord);
	statistics.recordsOffset = sizeof(TeamStatisticsHeader);
	statistics.historyFrames = dims.statisticsHistoryFrames;
	TerrainLogHeader& terrain = record<TerrainLogHeader>(h.terrainOffset);
	terrain.capacity = dims.terrainChangeCapacity;
	terrain.recordBytes = sizeof(TerrainChangeRecord);
	terrain.recordsOffset = sizeof(TerrainLogHeader);
	terrain.frame = -1;
	GameEventLogHeader& gameEvents = record<GameEventLogHeader>(h.gameEventsOffset);
	gameEvents.capacity = dims.gameEventCapacity;
	gameEvents.recordBytes = sizeof(GameEventRecord);
	gameEvents.recordsOffset = sizeof(GameEventLogHeader);
}

Header& Block::header() const { return record<Header>(0); }

std::span<float> Block::Heights() const
{
	return {reinterpret_cast<float*>(at(header().heightmapOffset)),
		std::size_t(header().heightmapWidth) * header().heightmapHeight};
}

TerrainLogHeader& Block::TerrainHeader() const { return record<TerrainLogHeader>(header().terrainOffset); }

std::span<TerrainChangeRecord> Block::TerrainRecords() const
{
	const TerrainLogHeader& log = TerrainHeader();
	return {reinterpret_cast<TerrainChangeRecord*>(at(header().terrainOffset + log.recordsOffset)), log.capacity};
}

FrameSlotHeader& Block::slot(std::uint32_t index) const
{
	return record<FrameSlotHeader>(header().frameSlotOffset + index * header().frameSlotBytes);
}

void Block::PublishMap(std::span<const float> heights, const MapInfoRecord& map, const LightingRecord& lighting,
	const GroundRecord& ground, const WaterRecord& water)
{
	record<GroundRecord>(header().groundOffset) = ground;
	record<WaterRecord>(header().waterOffset) = water;
	const std::size_t count = std::size_t(header().heightmapWidth) * header().heightmapHeight;
	std::memcpy(at(header().heightmapOffset), heights.data(), std::min(count, heights.size()) * sizeof(float));
	record<MapInfoRecord>(header().mapInfoOffset) = map;
	record<LightingRecord>(header().lightingOffset) = lighting;
	StoreRelease(header().state, static_cast<std::uint32_t>(State::Running));
}

bool Block::NextFrame(std::int32_t frame)
{
	const bool begins = frame != nextFrame;
	if (begins) {
		++epoch;
		epochPublish = LoadRelaxed(header().publishCount) + 1;
	}
	nextFrame = std::int64_t(frame) + 1;
	return begins;
}

std::span<UnitRecord> Block::BeginFrame(std::int32_t frame)
{
	writingSlot = LoadRelaxed(header().publishCount) % FRAME_SLOTS;
	FrameSlotHeader& s = slot(writingSlot);
	BeginWrite(s.sequence);
	StoreRelaxed(s.frame, frame);
	auto* records = reinterpret_cast<UnitRecord*>(reinterpret_cast<std::byte*>(&s) + s.recordsOffset);
	return {records, Capacity()};
}

void Block::EndFrame(std::uint32_t unitCount, const FrameCounts& counts)
{
	FrameSlotHeader& s = slot(writingSlot);
	StoreRelaxed(s.unitCount, std::min(unitCount, Capacity()));
	StoreRelaxed(s.piecesWritten, counts.piecesWritten);
	StoreRelaxed(s.pieceUnitsWritten, counts.pieceUnitsWritten);
	StoreRelaxed(s.eventsEnd, LoadRelaxed(EventHeader().written));
	StoreRelaxed(s.projectilesWritten, counts.projectilesWritten);
	EndWrite(s.sequence);
	StoreRelease(header().publishCount, LoadRelaxed(header().publishCount) + 1);
}

std::span<PieceDirectoryEntry> Block::PieceDirectory() const
{
	return {&record<PieceDirectoryEntry>(header().pieceDirectoryOffset), header().maxUnits};
}

std::span<PieceRecord> Block::PiecePool() const
{
	return {&record<PieceRecord>(header().piecePoolOffset), header().piecePoolCapacity};
}

ProjectileTableHeader& Block::ProjectileHeader() const
{
	return record<ProjectileTableHeader>(header().projectilesOffset);
}

std::span<ProjectileRecord> Block::ProjectileSlots() const
{
	const ProjectileTableHeader& table = ProjectileHeader();
	return {&record<ProjectileRecord>(header().projectilesOffset + table.recordsOffset), table.capacity};
}

EventRingHeader& Block::EventHeader() const
{
	return record<EventRingHeader>(header().eventsOffset);
}

std::span<EventRecord> Block::EventSlots() const
{
	const EventRingHeader& ring = EventHeader();
	return {&record<EventRecord>(header().eventsOffset + ring.recordsOffset), ring.capacity};
}

FeatureTableHeader& Block::FeatureHeader() const
{
	return record<FeatureTableHeader>(header().featuresOffset);
}

std::span<FeatureRecord> Block::FeatureSlots() const
{
	const FeatureTableHeader& table = FeatureHeader();
	return {&record<FeatureRecord>(header().featuresOffset + table.recordsOffset), table.capacity};
}

template <class T> std::span<T> Block::BeginTable(std::uint32_t offset)
{
	TableHeader& table = record<TableHeader>(offset);
	BeginWrite(table.sequence);
	return {reinterpret_cast<T*>(at(offset + table.recordsOffset)), table.count};
}

void Block::EndTable(std::uint32_t offset)
{
	EndWrite(record<TableHeader>(offset).sequence);
}

std::span<UnitDefRecord> Block::BeginUnitDefs() { return BeginTable<UnitDefRecord>(unitDefsOffset); }
std::span<TeamRecord> Block::BeginTeams() { return BeginTable<TeamRecord>(teamsOffset); }
std::span<WeaponDefRecord> Block::BeginWeaponDefs() { return BeginTable<WeaponDefRecord>(header().weaponDefsOffset); }
std::span<FeatureDefRecord> Block::BeginFeatureDefs() { return BeginTable<FeatureDefRecord>(header().featureDefsOffset); }
std::span<IconTypeRecord> Block::BeginIconTypes() { return BeginTable<IconTypeRecord>(header().iconTypesOffset); }

std::span<SoundItemRecord> Block::BeginSoundItems() { return BeginTable<SoundItemRecord>(header().soundItemsOffset); }

std::uint32_t Block::PublishBuilders(std::int32_t frame, std::span<const BuilderRecord> builders)
{
	BuilderListHeader& list = record<BuilderListHeader>(header().buildersOffset);
	const auto count = static_cast<std::uint32_t>(std::min<std::size_t>(builders.size(), list.capacity));
	BeginWrite(list.sequence);
	std::memcpy(at(header().buildersOffset + list.recordsOffset), builders.data(), count * sizeof(BuilderRecord));
	StoreRelaxed(list.count, count);
	StoreRelaxed(list.frame, frame);
	EndWrite(list.sequence);
	return count;
}

std::span<const TeamRecord> Block::Teams() const
{
	const TableHeader& table = record<TableHeader>(teamsOffset);
	return {reinterpret_cast<const TeamRecord*>(at(teamsOffset + table.recordsOffset)), table.count};
}

bool Block::ReadNewCamera(CameraRecord& out)
{
	return ReadNew(record<CameraRecord>(header().cameraInOffset), out, lastCameraSequence);
}

void Block::EchoCamera(const CameraRecord& camera, std::int32_t frame)
{
	CameraRecord echo = camera;
	echo.frame = frame;
	echo.inputSequence = camera.sequence;
	WriteLocked(record<CameraRecord>(header().cameraEchoOffset), echo);
}

bool Block::ReadNewPlayback(PlaybackRequest& out)
{
	return ReadNew(record<PlaybackRequest>(header().playbackInOffset), out, lastPlaybackSequence);
}

void Block::PublishPlaybackStatus(const PlaybackStatus& status)
{
	WriteLocked(record<PlaybackStatus>(header().playbackStatusOffset), status);
}

bool Block::ReadNewAssetRequest(std::string& path, std::uint32_t& sequence)
{
	AssetRequest request{};
	if (!ReadNew(record<AssetRequest>(header().assetRequestOffset), request, lastAssetSequence))
		return false;
	path.assign(request.path, strnlen(request.path, sizeof(request.path)));
	sequence = request.sequence;
	return true;
}

void Block::PublishAssetResponse(const AssetResponse& response)
{
	WriteLocked(record<AssetResponse>(header().assetResponseOffset), response);
}

bool Block::AssetReleased(std::uint32_t sequence) const
{
	return LoadAcquire(record<AssetRequest>(header().assetRequestOffset).releasedSequence) == sequence;
}

// ---- team states and players ----

bool Block::PublishTeamStates(std::int32_t frame, std::span<const TeamStateRecord> states, std::array<float, 3> wind)
{
	TeamStateHeader& table = record<TeamStateHeader>(header().teamStatesOffset);
	auto* records = reinterpret_cast<TeamStateRecord*>(at(header().teamStatesOffset + table.recordsOffset));
	const std::size_t count = std::min<std::size_t>(states.size(), table.count);
	if (table.frame >= 0 && std::memcmp(records, states.data(), count * sizeof(TeamStateRecord)) == 0)
		return false;
	BeginWrite(table.sequence);
	std::memcpy(records, states.data(), count * sizeof(TeamStateRecord));
	std::copy(wind.begin(), wind.end(), table.wind);
	StoreRelaxed(table.frame, frame);
	EndWrite(table.sequence);
	return true;
}

bool Block::PublishPlayers(std::span<const PlayerRecord> players)
{
	const std::uint32_t offset = header().playersOffset;
	TableHeader& table = record<TableHeader>(offset);
	auto* records = reinterpret_cast<PlayerRecord*>(at(offset + table.recordsOffset));
	const std::size_t count = std::min<std::size_t>(players.size(), table.count);
	if (table.sequence != 0 && std::memcmp(records, players.data(), count * sizeof(PlayerRecord)) == 0)
		return false;
	BeginWrite(table.sequence);
	std::memcpy(records, players.data(), count * sizeof(PlayerRecord));
	EndWrite(table.sequence);
	return true;
}

// ---- team statistics, game events, the view and unit details ----

bool Block::PublishTeamStatistics(std::int32_t frame, std::span<const TeamStatisticsRecord> statistics)
{
	TeamStatisticsHeader& table = record<TeamStatisticsHeader>(header().teamStatisticsOffset);
	auto* records = reinterpret_cast<TeamStatisticsRecord*>(at(header().teamStatisticsOffset + table.recordsOffset));
	const std::size_t count = std::min<std::size_t>(statistics.size(), table.count);
	if (table.frame >= 0 && std::memcmp(records, statistics.data(), count * sizeof(TeamStatisticsRecord)) == 0)
		return false;
	BeginWrite(table.sequence);
	std::memcpy(records, statistics.data(), count * sizeof(TeamStatisticsRecord));
	StoreRelaxed(table.frame, frame);
	EndWrite(table.sequence);
	return true;
}

std::uint32_t Block::AppendGameEvents(std::span<const GameEventRecord> events)
{
	if (events.empty())
		return 0;
	GameEventLogHeader& log = record<GameEventLogHeader>(header().gameEventsOffset);
	auto* records = reinterpret_cast<GameEventRecord*>(at(header().gameEventsOffset + log.recordsOffset));
	const std::size_t room = log.capacity - log.count;
	const std::size_t stored = std::min(room, events.size());
	BeginWrite(log.sequence);
	std::memcpy(records + log.count, events.data(), stored * sizeof(GameEventRecord));
	StoreRelaxed(log.count, log.count + static_cast<std::uint32_t>(stored));
	StoreRelaxed(log.lost, log.lost + static_cast<std::uint32_t>(events.size() - stored));
	EndWrite(log.sequence);
	return static_cast<std::uint32_t>(stored);
}

bool Block::ReadNewViewRequest(ViewRequest& out)
{
	return ReadNew(record<ViewRequest>(header().viewRequestOffset), out, lastViewSequence);
}

const ViewStatus& Block::View() const
{
	return record<ViewStatus>(header().viewOffset);
}

void Block::PublishViewStatus(std::int32_t allyTeam, std::int32_t sinceFrame, std::uint32_t requestSequence)
{
	ViewStatus status = View();
	status.allyTeam = allyTeam;
	status.sinceFrame = sinceFrame;
	status.requestSequence = requestSequence;
	WriteLocked(record<ViewStatus>(header().viewOffset), status);
}

std::uint32_t Block::PublishUnitFlags(std::int32_t frame, std::int32_t allyTeam, std::span<const std::uint32_t> ids,
	std::span<const std::uint8_t> flags)
{
	const ViewStatus& view = View();
	ViewPartHeader& part = record<ViewPartHeader>(header().viewOffset + view.unitFlagsOffset);
	auto* bytes = reinterpret_cast<std::uint8_t*>(at(header().viewOffset + view.unitFlagsOffset + sizeof(ViewPartHeader)));
	std::uint32_t changed = 0;
	BeginWrite(part.sequence);
	for (std::size_t i = 0; i < ids.size() && i < flags.size(); ++i) {
		const std::uint32_t id = ids[i];
		if (id >= view.unitFlagsCapacity || bytes[id] == flags[i])
			continue;
		std::atomic_ref<std::uint8_t>(bytes[id]).store(flags[i], std::memory_order_relaxed);
		++changed;
	}
	StoreRelaxed(part.frame, frame);
	StoreRelaxed(part.allyTeam, allyTeam);
	StoreRelaxed(part.count, changed);
	EndWrite(part.sequence);
	return changed;
}

bool Block::PublishGrid(std::int32_t frame, std::int32_t allyTeam, std::span<const std::uint8_t> cells)
{
	const ViewStatus& view = View();
	ViewPartHeader& part = record<ViewPartHeader>(header().viewOffset + view.gridOffset);
	auto* bytes = at(header().viewOffset + view.gridOffset + sizeof(ViewPartHeader));
	const std::size_t count = std::min<std::size_t>(cells.size(), std::size_t(view.gridWidth) * view.gridHeight);
	if (part.allyTeam == allyTeam && part.frame >= 0 && std::memcmp(bytes, cells.data(), count) == 0)
		return false;
	BeginWrite(part.sequence);
	std::memcpy(bytes, cells.data(), count);
	StoreRelaxed(part.frame, frame);
	StoreRelaxed(part.allyTeam, allyTeam);
	EndWrite(part.sequence);
	return true;
}

std::uint32_t Block::PublishRadarErrors(std::int32_t frame, std::int32_t allyTeam,
	std::span<const RadarErrorRecord> errors)
{
	const ViewStatus& view = View();
	ViewPartHeader& part = record<ViewPartHeader>(header().viewOffset + view.radarOffset);
	const auto count = static_cast<std::uint32_t>(std::min<std::size_t>(errors.size(), view.radarCapacity));
	BeginWrite(part.sequence);
	std::memcpy(at(header().viewOffset + view.radarOffset + sizeof(ViewPartHeader)), errors.data(),
		count * sizeof(RadarErrorRecord));
	StoreRelaxed(part.frame, frame);
	StoreRelaxed(part.allyTeam, allyTeam);
	StoreRelaxed(part.count, count);
	EndWrite(part.sequence);
	return count;
}

bool Block::ReadNewDetailsRequest(DetailsRequest& out)
{
	return ReadNew(record<DetailsRequest>(header().detailsRequestOffset), out, lastDetailsSequence);
}

void Block::PublishDetails(const DetailsAnswer& answer)
{
	DetailsAnswer copy = answer;
	copy.commandsOffset = offsetof(DetailsAnswer, commands);
	copy.commandBytes = sizeof(CommandRecord);
	WriteLocked(record<DetailsAnswer>(header().detailsOffset), copy);
}

bool Block::ReadNewOrdersRequest(OrdersRequest& out)
{
	return ReadNew(record<OrdersRequest>(header().ordersRequestOffset), out, lastOrdersSequence);
}

// Only what an answer changes: its frame and counts, the entries and the records in use.
void Block::PublishOrders(const OrdersAnswer& answer)
{
	OrdersAnswer& to = record<OrdersAnswer>(header().ordersOffset);
	const std::uint32_t entries = std::min<std::uint32_t>(answer.count, MAX_ORDER_UNITS);
	const std::uint32_t records = std::min<std::uint32_t>(answer.recordsWritten, ORDER_POOL_RECORDS);
	BeginWrite(to.sequence);
	StoreRelaxed(to.requestSequence, answer.requestSequence);
	StoreRelaxed(to.frame, answer.frame);
	StoreRelaxed(to.count, entries);
	StoreRelaxed(to.recordsWritten, records);
	StoreWords(to.entries, answer.entries, entries * sizeof(OrdersEntry));
	StoreWords(to.pool, answer.pool, records * sizeof(CommandRecord));
	EndWrite(to.sequence);
}

std::int64_t Block::OffsetOf(const void* data) const
{
	return static_cast<std::int64_t>(reinterpret_cast<std::uintptr_t>(data)) -
		static_cast<std::int64_t>(reinterpret_cast<std::uintptr_t>(memory.get()));
}

} // namespace RenderInterface
