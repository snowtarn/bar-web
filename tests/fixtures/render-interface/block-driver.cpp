// Test driver for engine/render-interface/RenderInterfaceBlock.cpp, built natively.
//   block-driver header          prints the header of a small block
//   block-driver frames          publishes three frames, prints each slot's state
//   block-driver camera          prints what the engine side reads in four cases
//   block-driver tables          changes the tables, prints their state
//   block-driver playback        prints what the engine side reads of playback requests
//   block-driver epochs          publishes frames that follow on and that do not, prints the epochs
//   block-driver asset           prints what the engine side reads of asset requests
//   block-driver strings         prints how strings are fitted into fields
//   block-driver fixture <file>  writes the fixture block (also read by renderer/ts)
//   block-driver lighting        prints the light the block carries
//   block-driver quantise        prints piece records for a few transforms
//   block-driver pool            adds, writes and removes units' pieces, prints the directory
//   block-driver slots           takes and frees projectile slots, prints which
//   block-driver projectiles     adds, corrects and removes projectiles, prints the table
//   block-driver predict         prints predicted positions and when a keyframe is due
//   block-driver events          publishes events past the ring's end, prints the ring
//   block-driver kinds           prints the shot kind of each weapon type
//   block-driver orientation     prints packed orientations and fractions
//   block-driver features        writes, moves and removes features, prints the table and events
//   block-driver teamstates      publishes team states, unchanged and changed
//   block-driver players         publishes players, unchanged and changed
//   block-driver view            applies view requests, publishes unit flags, grids and radar errors
//   block-driver grid            makes grids from line-of-sight maps at several mip levels
//   block-driver details         reads details requests, publishes an answer
//   block-driver orders          reads orders requests, publishes answers for several units
//   block-driver share           prints how records are shared by queues, rally orders and units
//   block-driver sounds          resolves sound names into sound items, makes a Sound event
//   block-driver water           prints the water the block carries
//   block-driver terrain         logs changed rectangles of the heightmap, prints heights and the log

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceFeatureTable.h"
#include "RenderInterfaceGameLog.h"
#include "RenderInterfaceGrid.h"
#include "RenderInterfaceIconTypes.h"
#include "RenderInterfaceOrders.h"
#include "RenderInterfaceOrientation.h"
#include "RenderInterfacePieces.h"
#include "RenderInterfaceShots.h"
#include "RenderInterfaceSoundItems.h"
#include "RenderInterfaceTerrain.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <initializer_list>
#include <optional>
#include <span>
#include <string>
#include <vector>

using namespace RenderInterface;

namespace {

const Dimensions SMALL{4, 3, 2, 8.0f, 3, 2, 8, 2, 4, 4, 3, 4, 2, 2, 2, 2, 1, 64.0f, 450, 3, 2, 4};
// The fixture's: as SMALL, with room in the event ring for all its events.
const Dimensions FIXTURE{4, 3, 2, 8.0f, 3, 2, 8, 3, 4, 8, 3, 4, 2, 2, 2, 2, 1, 64.0f, 450, 4, 3, 4};

// A unit record facing `heading`, upright.
UnitRecord Unit(std::uint32_t id, std::uint16_t def, std::uint8_t team, std::uint8_t flags, float x, float y, float z,
	float heading, float health = 1.0f, float built = 1.0f)
{
	UnitRecord record{id, def, team, flags, x, y, z, {}, PackFraction(health), PackFraction(built)};
	const PackedOrientation q = PackHeading(heading);
	std::copy(q.begin(), q.end(), record.orientation);
	return record;
}

// Directions of an object facing +z on a slope that rises along +x by `slope` radians.
Directions Slope(float slope)
{
	const float c = std::cos(slope);
	const float s = std::sin(slope);
	// up tilts towards -x; front stays +z; right = front x up
	return {{-c, -s, 0.0f}, {-s, c, 0.0f}, {0.0f, 0.0f, 1.0f}};
}

const Header& HeaderOf(const Block& block)
{
	return *reinterpret_cast<const Header*>(block.Bytes().data());
}

const FrameSlotHeader& SlotOf(const Block& block, std::uint32_t index)
{
	const Header& h = HeaderOf(block);
	return *reinterpret_cast<const FrameSlotHeader*>(block.Bytes().data() + h.frameSlotOffset + index * h.frameSlotBytes);
}

// What the renderer does: write a camera record into the block's input.
void WriteCamera(Block& block, std::uint32_t sequence, float x)
{
	auto* bytes = const_cast<std::byte*>(block.Bytes().data());
	auto* in = reinterpret_cast<CameraRecord*>(bytes + HeaderOf(block).cameraInOffset);
	in->sequence = sequence;
	in->position[0] = x;
	in->position[1] = 200.0f;
	in->position[2] = 300.0f;
	in->target[0] = 1.0f;
	in->target[1] = 2.0f;
	in->target[2] = 3.0f;
	in->fovY = 0.75f;
}

template <class T> T& RecordAt(Block& block, std::uint32_t offset)
{
	return *reinterpret_cast<T*>(const_cast<std::byte*>(block.Bytes().data()) + offset);
}

// What the renderer does: write a playback request.
void WritePlayback(Block& block, std::uint32_t sequence, float speed, std::uint32_t paused)
{
	auto& in = RecordAt<PlaybackRequest>(block, HeaderOf(block).playbackInOffset);
	in.sequence = sequence;
	in.speed = speed;
	in.paused = paused;
}

// What the renderer does: write an asset request.
void WriteAssetRequest(Block& block, std::uint32_t sequence, const char* path)
{
	auto& in = RecordAt<AssetRequest>(block, HeaderOf(block).assetRequestOffset);
	in.sequence = sequence;
	std::strncpy(in.path, path, sizeof(in.path) - 1);
}

const TableHeader& TableAt(const Block& block, std::uint32_t offset)
{
	return *reinterpret_cast<const TableHeader*>(block.Bytes().data() + offset);
}

UnitDefRecord UnitDef(std::uint32_t id, float size, float height, const char* name)
{
	UnitDefRecord def{};
	def.id = id;
	def.flags = DEF_PRESENT | DEF_MODEL_KNOWN;
	def.footprintX = size;
	def.footprintZ = size * 2;
	def.height = height;
	def.radius = height / 2;
	CopyString(def.name, name);
	CopyString(def.model, std::string(name) + ".s3o");
	CopyString(def.textures[0], "arm_color.dds");
	CopyString(def.textures[1], "arm_other.dds");
	return def;
}

TeamRecord Team(std::uint32_t id, std::uint32_t colour, const char* name)
{
	TeamRecord team{};
	team.id = id;
	team.allyTeam = id;
	team.colour = colour;
	team.flags = TEAM_PRESENT;
	CopyString(team.name, name);
	return team;
}

MapInfoRecord Map()
{
	MapInfoRecord map{};
	map.flags = MAP_HAS_WATER;
	map.minHeight = -10.0f;
	map.maxHeight = 50.0f;
	map.waterSurfaceColour[0] = 0.25f;
	map.waterSurfaceColour[1] = 0.5f;
	map.waterSurfaceColour[2] = 0.75f;
	map.waterPlaneColour[2] = 0.5f;
	CopyString(map.name, "Test Map 1.0");
	CopyString(map.fileName, "maps/test.smf");
	return map;
}

// Light as a map would set it (CMapInfo::light).
LightingRecord Lighting()
{
	return {{0.0f, 0.6f, 0.8f}, 100.0f, {0.4f, 0.4f, 0.5f}, 0.0f, {0.7f, 0.7f, 0.6f}, 0.0f, {0.5f, 0.5f, 0.5f}, 0.0f};
}

// A map with splat detail normals, as Supreme Isthmus has them.
GroundRecord Ground()
{
	GroundRecord ground{};
	ground.flags = GROUND_DIFFUSE_ALPHA;
	const float scales[] = {0.016f, 0.016f, 0.004f, 0.006f};
	const float mults[] = {1.4f, 0.6f, 0.6f, 0.5f};
	std::copy_n(scales, GROUND_SPLATS, ground.splatScales);
	std::copy_n(mults, GROUND_SPLATS, ground.splatMults);
	const float ambient[] = {0.5f, 0.5f, 0.5f};
	const float diffuse[] = {1.0f, 0.75f, 0.5f};
	std::copy_n(ambient, 3, ground.ambient);
	std::copy_n(diffuse, 3, ground.diffuse);
	ground.specular[0] = 0.25f;
	CopyString(ground.detailTex, "maps/detail.bmp");
	CopyString(ground.splatDistrTex, "maps/splat_distribution.dds");
	CopyString(ground.splatDetailNormalTex[0], "maps/cliff_dnts.tga");
	CopyString(ground.splatDetailNormalTex[3], "maps/sand_dnts.tga");
	CopyString(ground.blendNormalsTex, "maps/normals.dds");
	CopyString(ground.specularTex, "maps/specular.dds");
	return ground;
}

// Water as Supreme Isthmus sets it (CWaterRendering after Init).
WaterRecord Water()
{
	WaterRecord water{};
	water.flags = WATER_PRESENT;
	const float absorb[] = {0.03f, 0.02f, 0.009f};
	const float base[] = {0.05f, 0.7f, 0.6f};
	const float min[] = {0.0f, 0.01f, 0.01f};
	std::copy_n(absorb, 3, water.absorb);
	std::copy_n(base, 3, water.baseColour);
	std::copy_n(min, 3, water.minColour);
	water.surfaceAlpha = 0.1f;
	water.ambientFactor = 1.0f;
	std::fill_n(water.specularColour, 3, 0.5f);
	water.specularFactor = 1.4f;
	water.specularPower = 40.0f;
	water.fresnelMin = 0.08f;
	water.fresnelMax = 1.6f;
	water.fresnelPower = 8.0f;
	return water;
}

int PrintWater()
{
	Block block(SMALL);
	const float heights[6] = {};
	block.PublishMap(heights, Map(), Lighting(), Ground(), Water());
	const auto& w = RecordAt<WaterRecord>(block, HeaderOf(block).waterOffset);
	std::printf("flags=%u absorb=%g,%g,%g base=%g,%g,%g min=%g,%g,%g alpha=%g ambient=%g\n", w.flags, w.absorb[0],
		w.absorb[1], w.absorb[2], w.baseColour[0], w.baseColour[1], w.baseColour[2], w.minColour[0], w.minColour[1],
		w.minColour[2], w.surfaceAlpha, w.ambientFactor);
	std::printf("specular=%g,%g,%g factor=%g power=%g fresnel=%g,%g,%g\n", w.specularColour[0], w.specularColour[1],
		w.specularColour[2], w.specularFactor, w.specularPower, w.fresnelMin, w.fresnelMax, w.fresnelPower);
	return 0;
}

int PrintGround()
{
	Block block(SMALL);
	const float heights[6] = {};
	block.PublishMap(heights, Map(), Lighting(), Ground());
	const auto& g = RecordAt<GroundRecord>(block, HeaderOf(block).groundOffset);
	std::printf("flags=%u scales=%g,%g,%g,%g mults=%g,%g,%g,%g diffuse=%g,%g,%g\n", g.flags, g.splatScales[0],
		g.splatScales[1], g.splatScales[2], g.splatScales[3], g.splatMults[0], g.splatMults[1], g.splatMults[2],
		g.splatMults[3], g.diffuse[0], g.diffuse[1], g.diffuse[2]);
	std::printf("distr=%s normal1=%s normal2=%s normal4=%s blend=%s specular=%s\n", g.splatDistrTex,
		g.splatDetailNormalTex[0], g.splatDetailNormalTex[1], g.splatDetailNormalTex[3], g.blendNormalsTex, g.specularTex);
	return 0;
}

int PrintHeader()
{
	const Block block(SMALL);
	const Header& h = HeaderOf(block);
	std::printf("magic=%08x version=%u headerBytes=%u blockBytes=%u state=%u maxUnits=%u\n",
		h.magic, h.version, h.headerBytes, h.blockBytes, h.state, h.maxUnits);
	std::printf("unitRecordBytes=%u frameSlotCount=%u frameSlotOffset=%u frameSlotBytes=%u frameSlotCapacity=%u\n",
		h.unitRecordBytes, h.frameSlotCount, h.frameSlotOffset, h.frameSlotBytes, h.frameSlotCapacity);
	std::printf("heightmapOffset=%u heightmapWidth=%u heightmapHeight=%u squareSize=%g cameraInOffset=%u cameraEchoOffset=%u\n",
		h.heightmapOffset, h.heightmapWidth, h.heightmapHeight, h.squareSize, h.cameraInOffset, h.cameraEchoOffset);
	std::printf("mapInfoOffset=%u unitDefsOffset=%u teamsOffset=%u playbackInOffset=%u playbackStatusOffset=%u assetRequestOffset=%u assetResponseOffset=%u\n",
		h.mapInfoOffset, h.unitDefsOffset, h.teamsOffset, h.playbackInOffset, h.playbackStatusOffset,
		h.assetRequestOffset, h.assetResponseOffset);
	std::printf("lightingOffset=%u\n", h.lightingOffset);
	std::printf("pieceDirectoryOffset=%u piecePoolOffset=%u piecePoolCapacity=%u pieceRecordBytes=%u\n",
		h.pieceDirectoryOffset, h.piecePoolOffset, h.piecePoolCapacity, h.pieceRecordBytes);
	const TableHeader& defs = TableAt(block, h.unitDefsOffset);
	const TableHeader& teams = TableAt(block, h.teamsOffset);
	std::printf("unitDefs count=%u recordBytes=%u recordsOffset=%u teams count=%u recordBytes=%u recordsOffset=%u\n",
		defs.count, defs.recordBytes, defs.recordsOffset, teams.count, teams.recordBytes, teams.recordsOffset);
	const TableHeader& weapons = TableAt(block, h.weaponDefsOffset);
	const ProjectileTableHeader& projectiles = block.ProjectileHeader();
	const EventRingHeader& events = block.EventHeader();
	std::printf("weaponDefsOffset=%u count=%u recordBytes=%u projectilesOffset=%u capacity=%u recordBytes=%u recordsOffset=%u "
		"eventsOffset=%u capacity=%u recordBytes=%u recordsOffset=%u\n",
		h.weaponDefsOffset, weapons.count, weapons.recordBytes, h.projectilesOffset, projectiles.capacity,
		projectiles.recordBytes, projectiles.recordsOffset, h.eventsOffset, events.capacity, events.recordBytes,
		events.recordsOffset);
	const TableHeader& featureDefs = TableAt(block, h.featureDefsOffset);
	const FeatureTableHeader& features = block.FeatureHeader();
	std::printf("featureDefsOffset=%u count=%u recordBytes=%u featuresOffset=%u capacity=%u recordBytes=%u recordsOffset=%u\n",
		h.featureDefsOffset, featureDefs.count, featureDefs.recordBytes, h.featuresOffset, features.capacity,
		features.recordBytes, features.recordsOffset);
	const TableHeader& icons = TableAt(block, h.iconTypesOffset);
	const auto& builders = *reinterpret_cast<const BuilderListHeader*>(block.Bytes().data() + h.buildersOffset);
	std::printf("iconTypesOffset=%u count=%u recordBytes=%u buildersOffset=%u capacity=%u recordBytes=%u recordsOffset=%u frame=%d\n",
		h.iconTypesOffset, icons.count, icons.recordBytes, h.buildersOffset, builders.capacity, builders.recordBytes,
		builders.recordsOffset, builders.frame);
	std::printf("groundOffset=%u ordersRequestOffset=%u ordersOffset=%u\n", h.groundOffset, h.ordersRequestOffset,
		h.ordersOffset);
	const ViewStatus& view = block.View();
	std::printf("teamStatesOffset=%u playersOffset=%u viewRequestOffset=%u viewOffset=%u detailsRequestOffset=%u detailsOffset=%u\n",
		h.teamStatesOffset, h.playersOffset, h.viewRequestOffset, h.viewOffset, h.detailsRequestOffset, h.detailsOffset);
	std::printf("view allyTeam=%d unitFlagsOffset=%u capacity=%u gridOffset=%u grid=%ux%u cell=%g radarOffset=%u capacity=%u\n",
		view.allyTeam, view.unitFlagsOffset, view.unitFlagsCapacity, view.gridOffset, view.gridWidth, view.gridHeight,
		view.gridCellSize, view.radarOffset, view.radarCapacity);
	const auto& statistics = *reinterpret_cast<const TeamStatisticsHeader*>(block.Bytes().data() + h.teamStatisticsOffset);
	const auto& log = *reinterpret_cast<const GameEventLogHeader*>(block.Bytes().data() + h.gameEventsOffset);
	std::printf("teamStatisticsOffset=%u count=%u recordBytes=%u recordsOffset=%u historyFrames=%u frame=%d "
		"gameEventsOffset=%u capacity=%u recordBytes=%u recordsOffset=%u count=%u\n",
		h.teamStatisticsOffset, statistics.count, statistics.recordBytes, statistics.recordsOffset,
		statistics.historyFrames, statistics.frame, h.gameEventsOffset, log.capacity, log.recordBytes,
		log.recordsOffset, log.count);
	const TableHeader& sounds = TableAt(block, h.soundItemsOffset);
	std::printf("soundItemsOffset=%u count=%u recordBytes=%u recordsOffset=%u\n", h.soundItemsOffset, sounds.count,
		sounds.recordBytes, sounds.recordsOffset);
	std::printf("waterOffset=%u\n", h.waterOffset);
	const TerrainLogHeader& terrain = block.TerrainHeader();
	std::printf("terrainOffset=%u capacity=%u recordBytes=%u recordsOffset=%u written=%u frame=%d\n", h.terrainOffset,
		terrain.capacity, terrain.recordBytes, terrain.recordsOffset, terrain.written, terrain.frame);
	return 0;
}

void PrintTerrainState(const Block& block)
{
	const TerrainLogHeader& log = block.TerrainHeader();
	std::printf("sequence=%u written=%u frame=%d heights=", log.sequence, log.written, log.frame);
	for (const float h: block.Heights())
		std::printf("%g,", h);
	std::printf(" log=");
	for (const TerrainChangeRecord& r: block.TerrainRecords())
		std::printf("%d:%u,%u-%u,%u ", r.frame, r.x1, r.z1, r.x2, r.z2);
	std::printf("\n");
}

// A 3 x 2 map: a change inside it, one past its edges (clamped), one wholly
// outside (dropped), a frame with more than TERRAIN_CHANGES_PER_FRAME (their
// bounding rectangle), and the log wrapping round its four records.
int PrintTerrain()
{
	Block block(SMALL);
	const float start[6] = {1, 2, 3, 4, 5, 6};
	block.PublishMap(start, Map(), Lighting(), Ground(), Water());
	float engine[6] = {1, 2, 3, 4, 5, 6};
	TerrainLog terrain;
	std::printf("published=%u ", terrain.Publish(block, 5, engine)); // nothing changed
	PrintTerrainState(block);
	engine[1] = 20;
	engine[4] = 50;
	terrain.Changed(1, 0, 1, 1);
	terrain.Changed(1, 0, 1, 1); // the same again: logged once
	std::printf("published=%u ", terrain.Publish(block, 6, engine));
	PrintTerrainState(block);
	engine[2] = 30;
	engine[5] = 60;
	terrain.Changed(2, -3, 9, 9);
	terrain.Changed(4, 0, 6, 1);
	std::printf("published=%u ", terrain.Publish(block, 7, engine));
	PrintTerrainState(block);
	engine[0] = 10;
	for (std::uint32_t i = 0; i <= TERRAIN_CHANGES_PER_FRAME; ++i)
		terrain.Changed(i % 2, 0, i % 2, 0);
	std::printf("published=%u ", terrain.Publish(block, 8, engine));
	PrintTerrainState(block);
	terrain.Changed(0, 0, 0, 0);
	terrain.Changed(0, 1, 0, 1);
	terrain.Changed(1, 1, 1, 1);
	std::printf("published=%u ", terrain.Publish(block, 9, engine));
	PrintTerrainState(block);
	return 0;
}

// Icon types: the game's, with "default" first, looked up by name.
int PrintIcons()
{
	IconType ship;
	ship.name = "ship";
	ship.bitmap = "icons/ship.png";
	ship.size = 2.0f;
	ship.radiusAdjust = true;
	IconType air;
	air.name = "air";
	air.bitmap = "icons/air.png";
	const IconTypes given({ship, air});
	std::printf("count=%u default=%u air=%u ship=%u unknown=%u\n", given.Count(), given.IndexOf("default"),
		given.IndexOf("air"), given.IndexOf("ship"), given.IndexOf("armcom"));
	std::vector<IconTypeRecord> records(given.Count());
	given.Fill(records);
	for (const IconTypeRecord& r: records)
		std::printf("%s %s flags=%u size=%g distance=%g uv=%g,%g,%g,%g\n", r.name, r.bitmap, r.flags, r.size, r.distance,
			r.texCoords[0], r.texCoords[1], r.texCoords[2], r.texCoords[3]);
	IconType own = DefaultIconType();
	own.bitmap = "icons/own_default.png";
	const IconTypes withDefault({ship, own});
	std::printf("own default: count=%u first=%s\n", withDefault.Count(), [&] {
		std::vector<IconTypeRecord> r(withDefault.Count());
		withDefault.Fill(r);
		return std::string(r[0].bitmap);
	}().c_str());
	return 0;
}

BuilderRecord Builder(std::uint32_t id, BuildAction action, std::uint32_t target, float x)
{
	BuilderRecord r{};
	r.builderId = id;
	r.action = static_cast<std::uint8_t>(action);
	r.targetType = target == NO_TARGET ? 0 : BUILD_TARGET_UNIT;
	r.nanoPieceCount = 2;
	r.team = 1;
	r.nanoPieces[0] = 3;
	r.nanoPieces[1] = 5;
	r.nanoPieces[2] = NO_NANO_PIECE;
	r.nanoPieces[3] = NO_NANO_PIECE;
	r.targetId = target;
	r.target[0] = x;
	r.target[1] = 2.0f;
	r.target[2] = 3.0f;
	r.targetRadius = 12.0f;
	return r;
}

// The builder list: written whole per frame, cut at its capacity.
int PrintBuilders()
{
	Block block(SMALL);
	const auto& list = *reinterpret_cast<const BuilderListHeader*>(block.Bytes().data() + HeaderOf(block).buildersOffset);
	const BuilderRecord three[] = {Builder(1, BuildAction::Build, 7, 1.0f), Builder(2, BuildAction::Reclaim, 8, 2.0f),
		Builder(3, BuildAction::Terraform, NO_TARGET, 3.0f)};
	const std::uint32_t wrote = block.PublishBuilders(5, three);
	std::printf("wrote=%u count=%u frame=%d sequence=%u\n", wrote, list.count, list.frame, list.sequence);
	block.PublishBuilders(6, {});
	std::printf("wrote=0 count=%u frame=%d sequence=%u\n", list.count, list.frame, list.sequence);
	return 0;
}

void PublishUnits(Block& block, std::int32_t frame, std::uint32_t count)
{
	auto records = block.BeginFrame(frame);
	for (std::uint32_t i = 0; i < count && i < records.size(); ++i)
		records[i] = Unit(i, 1, 0, 0, 0, 0, 0, 0);
	block.EndFrame(count); // a count above the capacity is clamped
}

int PrintFrames()
{
	Block block(SMALL);
	for (std::int32_t frame = 10; frame < 13; ++frame) {
		PublishUnits(block, frame, frame == 12 ? 100 : 2); // 100 is above the capacity of 8
		const Header& h = HeaderOf(block);
		const std::uint32_t latest = (h.publishCount - 1) % h.frameSlotCount;
		const FrameSlotHeader& s = SlotOf(block, latest);
		std::printf("publishCount=%u slot=%u sequence=%u frame=%d units=%u\n",
			h.publishCount, latest, s.sequence, s.frame, s.unitCount);
	}
	return 0;
}

int PrintCamera()
{
	Block block(SMALL);
	CameraRecord camera{};
	const auto read = [&](const char* label) {
		const bool got = block.ReadNewCamera(camera);
		std::printf("%s: %s\n", label, got ? "read" : "none");
	};
	read("nothing written");
	WriteCamera(block, 1, 100.0f);
	read("odd sequence");
	WriteCamera(block, 2, 100.0f);
	read("even sequence");
	read("same sequence again");
	block.EchoCamera(camera, 42);
	const auto& echo = *reinterpret_cast<const CameraRecord*>(block.Bytes().data() + HeaderOf(block).cameraEchoOffset);
	std::printf("echo: sequence=%u frame=%d input=%u position=%g,%g,%g fov=%g\n", echo.sequence, echo.frame,
		echo.inputSequence, echo.position[0], echo.position[1], echo.position[2], echo.fovY);
	return 0;
}

int PrintTables()
{
	Block block(SMALL);
	const auto defs = block.BeginUnitDefs();
	const std::uint32_t whileWriting = TableAt(block, HeaderOf(block).unitDefsOffset).sequence;
	defs[1] = UnitDef(1, 16, 20, "armpw");
	block.EndUnitDefs();
	std::printf("unit defs: %zu records, sequence %u while writing, %u after\n", defs.size(), whileWriting,
		TableAt(block, HeaderOf(block).unitDefsOffset).sequence);
	block.BeginTeams()[1].colour = 0xff0000ffu;
	block.EndTeams();
	std::printf("teams: sequence %u, team 1 colour %08x\n", TableAt(block, HeaderOf(block).teamsOffset).sequence,
		block.Teams()[1].colour);
	return 0;
}

int PrintPlayback()
{
	Block block(SMALL);
	PlaybackRequest request{};
	const auto read = [&](const char* label) {
		const bool got = block.ReadNewPlayback(request);
		std::printf("%s: %s\n", label, got ? "read" : "none");
	};
	read("nothing written");
	WritePlayback(block, 1, 2.0f, 0);
	read("odd sequence");
	WritePlayback(block, 2, 2.0f, 1);
	read("even sequence");
	read("same sequence again");
	std::printf("request: sequence=%u speed=%g paused=%u\n", request.sequence, request.speed, request.paused);
	block.PublishPlaybackStatus({0, 99, 1.5f, 2.0f, 1, 2, 3, 4});
	const auto& status = RecordAt<PlaybackStatus>(block, HeaderOf(block).playbackStatusOffset);
	std::printf("status: sequence=%u frame=%d speed=%g wanted=%g paused=%u request=%u epoch=%u epochPublish=%u\n",
		status.sequence, status.frame, status.speedFactor, status.wantedSpeed, status.paused, status.requestSequence,
		status.epoch, status.epochPublish);
	return 0;
}

int PrintAsset()
{
	Block block(SMALL);
	std::string path;
	std::uint32_t sequence = 0;
	std::printf("nothing written: %s\n", block.ReadNewAssetRequest(path, sequence) ? "read" : "none");
	WriteAssetRequest(block, 2, "maps/test.smf");
	const bool got = block.ReadNewAssetRequest(path, sequence);
	std::printf("request: %s sequence=%u path=%s\n", got ? "read" : "none", sequence, path.c_str());
	const std::byte* inside = block.Bytes().data() + 100;
	std::printf("offset of block byte 100: %lld\n", static_cast<long long>(block.OffsetOf(inside)));
	std::printf("released before: %s\n", block.AssetReleased(2) ? "yes" : "no");
	RecordAt<AssetRequest>(block, HeaderOf(block).assetRequestOffset).releasedSequence = 2;
	std::printf("released after: %s\n", block.AssetReleased(2) ? "yes" : "no");
	return 0;
}

int PrintLighting()
{
	Block block(SMALL);
	const float heights[6] = {};
	block.PublishMap(heights, Map(), Lighting());
	const auto& light = RecordAt<LightingRecord>(block, HeaderOf(block).lightingOffset);
	std::printf("sun=%g,%g,%g exponent=%g ambient=%g,%g,%g diffuse=%g,%g,%g specular=%g,%g,%g\n",
		light.sunDirection[0], light.sunDirection[1], light.sunDirection[2], light.specularExponent,
		light.modelAmbient[0], light.modelAmbient[1], light.modelAmbient[2], light.modelDiffuse[0],
		light.modelDiffuse[1], light.modelDiffuse[2], light.modelSpecular[0], light.modelSpecular[1],
		light.modelSpecular[2]);
	return 0;
}

int PrintStrings()
{
	char field[6];
	const bool fits = CopyString(field, "abcde");
	std::printf("abcde: %s %s\n", field, fits ? "whole" : "cut");
	const bool cut = CopyString(field, "abcdefgh");
	std::printf("abcdefgh: %s %s\n", field, cut ? "whole" : "cut");
	return 0;
}

// A piece as a script leaves it: translation, Euler angles in radians, visibility.
PieceTransform Piece(float tx, float ty, float tz, float rx, float ry, float rz, bool visible = true)
{
	return {{tx, ty, tz}, {rx, ry, rz}, visible};
}

void PrintRecord(const char* label, const PieceRecord& r)
{
	std::printf("%s: translation=%d,%d,%d rotation=%d,%d,%d flags=%u\n", label, r.translation[0], r.translation[1],
		r.translation[2], r.rotation[0], r.rotation[1], r.rotation[2], r.flags);
}

int PrintQuantise()
{
	PrintRecord("identity", Quantise(Piece(0, 0, 0, 0, 0, 0)));
	PrintRecord("moved", Quantise(Piece(1.5f, -2.0f, 100.03125f, 0, 0, 0)));
	PrintRecord("turned", Quantise(Piece(0, 0, 0, 1.5707964f, -3.1415927f, 0.5f)));
	PrintRecord("whole turns", Quantise(Piece(0, 0, 0, 1.5707964f + 4 * 3.1415927f, -7.0f, 3.1415927f)));
	PrintRecord("hidden", Quantise(Piece(0, 0, 0, 0, 0, 0, false)));
	PrintRecord("far", Quantise(Piece(0, -5000.0f, 3000.0f, 0, 0, 0)));
	return 0;
}

void PrintEntry(const Block& block, std::uint32_t id)
{
	const PieceDirectoryEntry& e = block.PieceDirectory()[id];
	std::printf("unit %u: sequence=%u frame=%d first=%u count=%u def=%u\n", id, e.sequence, e.frame, e.firstRecord,
		e.pieceCount, e.unitDefId);
}

int PrintPool()
{
	Block block(SMALL); // 8 records
	PiecePool pool(block);
	std::printf("add 1: %s\n", pool.Add(1, 7, 3, 10) ? "room" : "full");
	std::printf("add 2: %s\n", pool.Add(2, 8, 4, 10) ? "room" : "full");
	std::printf("add 3: %s\n", pool.Add(3, 9, 2, 10) ? "room" : "full"); // 7 + 2 > 8
	PrintEntry(block, 1);
	PrintEntry(block, 2);
	PrintEntry(block, 3);
	const PieceChange changes[] = {{2, Quantise(Piece(0, 0, 0, 0, 1.5707964f, 0))}};
	pool.Write(1, 11, changes);
	PrintEntry(block, 1);
	PrintRecord("unit 1 piece 2", pool.Records(1)[2]);
	pool.Write(2, 11, {});
	PrintEntry(block, 2); // nothing changed: no new sequence
	pool.Remove(1);
	PrintEntry(block, 1);
	std::printf("in use %u\n", pool.RecordsInUse());
	std::printf("add 0: %s\n", pool.Add(0, 7, 3, 12) ? "room" : "full"); // reuses unit 1's records
	PrintEntry(block, 0);
	PrintRecord("unit 0 piece 2", pool.Records(0)[2]);
	return 0;
}

WeaponDefRecord WeaponDef(std::uint32_t id, ShotKind kind, std::uint32_t colour, float areaOfEffect, const char* name)
{
	WeaponDefRecord def{};
	def.id = id;
	def.flags = WEAPON_PRESENT;
	def.kind = static_cast<std::uint32_t>(kind);
	def.colour = colour;
	def.size = 2.5f;
	def.thickness = 1.5f;
	def.areaOfEffect = areaOfEffect;
	def.range = 600.0f;
	CopyString(def.name, name);
	return def;
}

// A projectile's first keyframe: position, velocity and acceleration per frame.
ProjectileRecord Shot(std::uint32_t id, ShotKind kind, std::uint16_t weaponDefId, std::int32_t frame,
	std::array<float, 3> p, std::array<float, 3> v, std::array<float, 3> a)
{
	ProjectileRecord r{};
	r.frame = frame;
	r.id = id;
	r.kind = static_cast<std::uint8_t>(kind);
	r.team = 1;
	r.weaponDefId = weaponDefId;
	std::copy(p.begin(), p.end(), r.position);
	std::copy(v.begin(), v.end(), r.velocity);
	std::copy(a.begin(), a.end(), r.acceleration);
	r.ownerId = 3;
	r.createdFrame = frame;
	return r;
}

EventRecord Event(std::int32_t frame, EventType type, ShotKind kind, std::uint16_t weaponDefId,
	std::array<float, 3> p, std::array<float, 3> v, float radius, std::uint32_t unitId, std::uint16_t duration)
{
	EventRecord e{};
	e.frame = frame;
	e.type = static_cast<std::uint8_t>(type);
	e.kind = static_cast<std::uint8_t>(kind);
	e.weaponDefId = weaponDefId;
	std::copy(p.begin(), p.end(), e.position);
	std::copy(v.begin(), v.end(), e.vector);
	e.radius = radius;
	e.unitId = unitId;
	e.team = unitId == NO_UNIT ? NO_TEAM : 1;
	e.duration = duration;
	return e;
}

void PrintSlot(const Block& block, std::uint32_t slot)
{
	const ProjectileRecord& r = block.ProjectileSlots()[slot];
	std::printf("slot %u: sequence=%u frame=%d id=%u kind=%u flags=%u position=%g,%g,%g\n", slot, r.sequence, r.frame,
		r.id, r.kind, r.flags, r.position[0], r.position[1], r.position[2]);
}

void PrintTable(const Block& block)
{
	const ProjectileTableHeader& h = block.ProjectileHeader();
	std::printf("slotsInUse=%u liveCount=%u noRoom=%u\n", h.slotsInUse, h.liveCount, h.noRoom);
}

int PrintSlots()
{
	SlotAllocator slots(130);
	const std::uint32_t a = slots.Acquire();
	const std::uint32_t b = slots.Acquire();
	const std::uint32_t c = slots.Acquire();
	std::printf("acquired %u %u %u, end %u\n", a, b, c, slots.End());
	slots.Release(b);
	std::printf("released 1: end %u, in use %u, next %u\n", slots.End(), slots.InUse(), slots.Acquire());
	slots.Release(c);
	std::printf("released 2: end %u\n", slots.End());
	slots.Release(1);
	slots.Release(0);
	std::printf("released all: end %u, in use %u\n", slots.End(), slots.InUse());
	std::uint32_t last = 0;
	for (int i = 0; i < 130; ++i)
		last = slots.Acquire();
	std::printf("130 acquired: last %u, then %s, end %u\n", last, slots.Acquire() == NO_SLOT ? "full" : "room", slots.End());
	return 0;
}

int PrintProjectiles()
{
	Block block(SMALL); // 4 slots
	ProjectileTable table(block);
	for (std::uint32_t id = 10; id < 15; ++id) {
		const std::uint32_t slot = table.Add(Shot(id, ShotKind::Cannon, 1, 5, {float(id), 0, 0}, {1, 0, 0}, {0, -0.1f, 0}));
		std::printf("add %u: %s\n", id, slot == NO_SLOT ? "full" : std::to_string(slot).c_str());
	}
	table.EndFrame();
	PrintTable(block);
	table.Update(1, Shot(11, ShotKind::Cannon, 1, 6, {20, 1, 0}, {1, 0, 0}, {0, 0, 0}));
	PrintSlot(block, 1);
	table.Remove(3);
	table.Remove(2);
	table.EndFrame();
	PrintSlot(block, 3);
	PrintTable(block);
	return 0;
}

int PrintPredict()
{
	const ProjectileRecord shell = Shot(1, ShotKind::Cannon, 1, 100, {0, 50, 0}, {10, 2, 0}, {0, -0.5f, 0});
	for (const float k: {0.0f, 1.0f, 2.0f, 0.5f}) {
		float p[3];
		PredictPosition(shell, k, p);
		std::printf("k=%g: %g,%g,%g\n", k, p[0], p[1], p[2]);
	}
	// The engine's own steps: speed += gravity, then position += speed.
	float position[3] = {0, 50, 0};
	float speed[3] = {10, 2, 0}; // the keyframe's velocity: the speed after its frame's step
	for (int step = 1; step <= 40; ++step) {
		speed[1] -= 0.5f;
		for (int i = 0; i < 3; ++i)
			position[i] += speed[i];
	}
	std::printf("engine after 40 frames: %g,%g,%g, left prediction: %s\n", position[0], position[1], position[2],
		LeftPrediction(shell, 140, position) ? "yes" : "no");
	position[2] += 0.6f;
	std::printf("0.6 elmos off: left prediction: %s\n", LeftPrediction(shell, 140, position) ? "yes" : "no");
	return 0;
}

// Frames 1, 2, 3, then 10 (a seek ahead), 10 again, 5 (a seek back), 6:
// each one that does not follow the last begins an epoch from its publish; the
// events published with a frame carry its epoch.
int PrintEpochs()
{
	Block block(SMALL);
	EventRing ring(block);
	std::printf("before any frame: epoch=%u\n", block.Epoch());
	for (const std::int32_t frame: {1, 2, 3, 10, 10, 5, 6}) {
		const bool begins = block.NextFrame(frame);
		const EventRecord events[] = {Event(frame, EventType::Explosion, ShotKind::Cannon, 1, {0, 0, 0}, {}, 16, NO_UNIT, 0)};
		ring.Publish(events);
		block.BeginFrame(frame);
		block.EndFrame(0);
		const EventRecord& e = block.EventSlots()[(block.EventHeader().written - 1) % block.EventHeader().capacity];
		std::printf("frame %d: %s epoch=%u epochPublish=%u publishCount=%u event epoch=%u\n", frame,
			begins ? "begins" : "follows", block.Epoch(), block.EpochPublish(), HeaderOf(block).publishCount, e.epoch);
	}
	return 0;
}

int PrintEvents()
{
	Block block(SMALL); // 4 records
	EventRing ring(block);
	const auto publish = [&](std::int32_t frame, std::uint32_t count) {
		std::vector<EventRecord> events;
		for (std::uint32_t i = 0; i < count; ++i)
			events.push_back(Event(frame, EventType::Explosion, ShotKind::Cannon, 1, {float(i), 0, 0}, {}, 16, NO_UNIT, 0));
		ring.Publish(events);
		const EventRingHeader& h = block.EventHeader();
		std::printf("frame %d, %u events: written=%u reserved=%u lost=%u\n", frame, count, h.written, h.reserved, h.lost);
	};
	publish(1, 3);
	publish(2, 0);
	publish(3, 2);
	for (std::uint32_t i = 0; i < 4; ++i) {
		const EventRecord& e = block.EventSlots()[i];
		std::printf("record %u: frame=%d x=%g\n", i, e.frame, e.position[0]);
	}
	publish(4, 6);
	std::printf("record 0: frame=%d x=%g\n", block.EventSlots()[0].frame, block.EventSlots()[0].position[0]);
	return 0;
}

// Whether weapons with these damages per armour class hurt anything.
int PrintHarmless()
{
	const std::vector<std::vector<float>> cases = {{0.0f, 0.0f, 0.0f}, {0.0f, 150.0f}, {}};
	for (const auto& damages: cases)
		std::printf("%s ", Harmless(damages) ? "harmless" : "harmful");
	std::printf("\n");
	return 0;
}

int PrintKinds()
{
	for (const char* type: {"Cannon", "AircraftBomb", "LaserCannon", "EmgCannon", "MissileLauncher", "StarburstLauncher",
		"TorpedoLauncher", "Flame", "DGun", "BeamLaser", "LightningCannon", "Melee", "Shield"})
		std::printf("%s=%u ", type, static_cast<unsigned>(ShotKindOfWeaponType(type)));
	std::printf("\n");
	return 0;
}

// gamedata/sounds.lua as the fixture has it: two weapon sounds and a default.
SoundDefs FixtureSoundDefs()
{
	SoundDefs defs;
	defs.items["flashemg"] = {{"file", "Sounds/Weapons/FlashEMG.wav"}, {"gain", "0.36"}, {"gainmod", "0.06"},
		{"pitchmod", "0.17"}, {"rolloff", "1.4"}, {"maxconcurrent", "7"}};
	defs.items["xplomed2"] = {{"file", "sounds/weapons/xplomed2.wav"}, {"priority", "1"}, {"maxdist", "3000"},
		{"in3d", "0"}};
	defs.defaults = {{"gain", "0.5"}};
	return defs;
}

bool FixtureFileExists(const std::string& path)
{
	return path == "Sounds/Weapons/FlashEMG.wav" || path == "sounds/weapons/xplomed2.wav" || path == "sounds/beep.wav" ||
		path == "sounds/ui/click.ogg";
}

// Sound 2 (xplomed2) played at the frame 8 explosion, from unit 1.
SoundPlay FixtureHit()
{
	SoundPlay play;
	play.sound = 2;
	play.volume = 2.5f;
	play.positioned = true;
	play.position[0] = 4.0f;
	play.position[1] = 5.0f;
	play.position[2] = 4.0f;
	play.unitId = 1;
	play.team = 1;
	return play;
}

void WriteFixtureSounds(Block& block)
{
	SoundItems items(FixtureSoundDefs(), FixtureFileExists);
	items.Add("flashemg");
	items.Add("xplomed2");
	const auto records = block.BeginSoundItems();
	std::copy(items.Records().begin(), items.Records().end(), records.begin());
	block.EndSoundItems();
}

void PrintSoundItem(const SoundItems& items, const std::string& name)
{
	const std::uint16_t id = items.Find(name);
	const SoundItemRecord& r = items.Records()[id];
	std::printf("%s: id=%u flags=%u name=%s file=%s gain=%g gainMod=%g pitch=%g pitchMod=%g rolloff=%g maxDist=%g "
		"priority=%d maxConcurrent=%u\n", name.c_str(), id, r.flags, r.name, r.file, r.gain, r.gainMod, r.pitch,
		r.pitchMod, r.rolloff, r.maxDist, r.priority, r.maxConcurrent);
}

// Names resolved as the engine's sound system resolves them, then a Sound event.
int PrintSounds()
{
	SoundItems items(FixtureSoundDefs(), FixtureFileExists);
	for (const std::string name: {"FlashEMG", "xplomed2", "flashemg", "beep", "sounds/ui/click.ogg", "missing", ""}) {
		items.Add(name);
		PrintSoundItem(items, name);
	}
	std::printf("again: FlashEMG=%u count=%zu\n", items.Add("FlashEMG"), items.Records().size());
	const EventRecord e = SoundEventOf(FixtureHit(), 8);
	std::printf("event frame=%d type=%u kind=%u sound=%u position=%g,%g,%g volume=%g unit=%u team=%u flags=%u\n",
		e.frame, e.type, e.kind, e.weaponDefId, e.position[0], e.position[1], e.position[2], e.radius, e.unitId,
		e.team, e.flags);
	SoundPlay ui;
	ui.sound = 1;
	ui.channel = SoundChannel::Interface;
	ui.flags = SOUND_EVENT_IN_VIEW;
	const EventRecord u = SoundEventOf(ui, 9);
	std::printf("event frame=%d kind=%u sound=%u unit=%u team=%u flags=%u\n", u.frame, u.kind, u.weaponDefId, u.unitId,
		u.team, u.flags);
	return 0;
}

// The fixture's shots: frame 7 adds a shell (slot 0), a missile (slot 1) and a
// laser bolt (slot 2), and a unit fires; frame 8 corrects the missile, removes
// the laser, and has an explosion and a beam.
void WriteFixtureShots7(Block& block, ProjectileTable& table, EventRing& ring)
{
	table.Add(Shot(21, ShotKind::Cannon, 0, 7, {8, 20, 8}, {2, 1.5f, 0}, {0, -0.1f, 0}));
	table.Add(Shot(22, ShotKind::Missile, 1, 7, {16, 10, 0}, {0, 0, 3}, {0, 0, 0}));
	table.Add(Shot(23, ShotKind::Laser, 1, 7, {0, 5, 0}, {4, 0, 4}, {0, 0, 0}));
	table.EndFrame();
	const EventRecord fired[] = {
		Event(7, EventType::WeaponFired, ShotKind::Cannon, 0, {8, 20, 8}, {2, 1.5f, 0}, 0, 3, 0),
	};
	ring.Publish(fired);
	(void)block;
}

void WriteFixtureShots8(ProjectileTable& table, EventRing& ring)
{
	table.Update(1, Shot(22, ShotKind::Missile, 1, 8, {17, 10, 3}, {1, 0, 3}, {0.5f, 0, 0}));
	table.Remove(2);
	table.EndFrame();
	const EventRecord events[] = {
		Event(8, EventType::Explosion, ShotKind::Laser, 1, {4, 5, 4}, {}, 24, 3, 0),
		Event(8, EventType::Beam, ShotKind::Beam, NO_WEAPON, {0, 10, 0}, {16, 0, 8}, 1.5f, 1, 3),
		SoundEventOf(FixtureHit(), 8), // the explosion's hit sound
	};
	ring.Publish(events);
}

// The fixture's pieces: unit 1 (three pieces) added at frame 7 and changed at
// frame 8; unit 3 (two pieces) added at frame 7 and removed at frame 8.
void WriteFixturePieces(Block& block)
{
	PiecePool pool(block);
	pool.Add(1, 12, 3, 7);
	pool.Add(3, 40, 2, 7);
	const PieceChange first[] = {
		{0, Quantise(Piece(1.0f, 2.0f, 3.0f, 0, 0, 0))},
		{1, Quantise(Piece(0, 4.0f, 0, 0, 1.5707964f, 0))},
		{2, Quantise(Piece(0, 0, -2.5f, 3.1415927f, 0, 0, false))},
	};
	pool.Write(1, 7, first);
	const PieceChange other[] = {{1, Quantise(Piece(0, 1.0f, 0, 0, 0, 0.5f))}};
	pool.Write(3, 7, other);
	const PieceChange second[] = {{1, Quantise(Piece(0, 4.0f, 0, 0.25f, -1.0f, 0))}};
	pool.Write(1, 8, second);
	pool.Remove(3);
}

// The directions of an upright object facing (sin heading, 0, cos heading).
Directions Facing(float heading)
{
	const float s = std::sin(heading);
	const float c = std::cos(heading);
	// right = front x up
	return {{-c, 0.0f, s}, {0.0f, 1.0f, 0.0f}, {s, 0.0f, c}};
}

void PrintPacked(const char* label, const PackedOrientation& q)
{
	std::printf("%s: %d %d %d %d\n", label, q[0], q[1], q[2], q[3]);
}

int PrintOrientation()
{
	PrintPacked("heading 0", PackOrientation(Facing(0.0f)));
	PrintPacked("heading pi/2", PackOrientation(Facing(1.5707964f)));
	PrintPacked("heading -pi/2", PackOrientation(Facing(-1.5707964f)));
	PrintPacked("heading pi", PackOrientation(Facing(3.1415927f)));
	PrintPacked("PackHeading pi/2", PackHeading(1.5707964f));
	PrintPacked("slope 0.5", PackOrientation(Slope(0.5f)));
	Directions rolled = Facing(0.0f); // banked by a quarter turn about its front: up becomes +x
	rolled = {{0.0f, 1.0f, 0.0f}, {1.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 1.0f}};
	PrintPacked("rolled", PackOrientation(rolled));
	std::printf("fractions: %u %u %u %u %u %u\n", PackFraction(0.0f), PackFraction(0.5f), PackFraction(1.0f),
		PackFraction(1.5f), PackFraction(-1.0f), PackFraction(std::nanf("")));
	OrientationCache cache(2);
	cache.Get(0, Facing(0.0f));
	cache.Get(0, Facing(0.0f));
	cache.Get(0, Facing(1.0f));
	cache.Get(5, Facing(1.0f)); // out of range: converted, not kept
	std::printf("cache conversions: %llu\n", static_cast<unsigned long long>(cache.Conversions()));
	return 0;
}

void PrintFeature(const Block& block, std::uint32_t id)
{
	const FeatureRecord& r = block.FeatureSlots()[id];
	std::printf("feature %u: sequence %u frame %d def %u team %u flags %u at %g %g %g\n", id, r.sequence, r.frame,
		r.featureDefId, r.team, r.flags, r.position[0], r.position[1], r.position[2]);
}

int PrintFeatures()
{
	Block block(SMALL);
	FeatureTable table(block);
	const auto wreck = [](std::int32_t frame, float x) {
		return FeatureRecord{0, frame, 1, 3, 0, {x, 0.0f, 0.0f}, {0, 0, 0, 32767}};
	};
	std::printf("write 1: %d, write 4: %d\n", table.Write(1, wreck(5, 8.0f)), table.Write(4, wreck(5, 8.0f)));
	table.Write(3, wreck(5, 16.0f));
	table.EndFrame();
	PrintFeature(block, 1);
	std::printf("live %u writes %u\n", block.FeatureHeader().liveCount, block.FeatureHeader().writes);
	table.Write(1, wreck(6, 9.0f));
	PrintFeature(block, 1);
	std::printf("remove 3: %d, remove 3 again: %d, remove 0: %d\n", table.Remove(3, 7), table.Remove(3, 7),
		table.Remove(0, 7));
	table.EndFrame();
	PrintFeature(block, 3);
	std::printf("live %u writes %u\n", block.FeatureHeader().liveCount, block.FeatureHeader().writes);
	const EventRecord e = FeatureEvent(3, block.FeatureSlots()[3], FEATURE_EVENT_REMOVED);
	std::printf("event: frame %d type %u def %u id %u team %u flags %u at %g\n", e.frame, e.type, e.weaponDefId,
		e.unitId, e.team, e.flags, e.position[0]);
	return 0;
}

// The fixture's features: definitions 1 (a wreck with a model) and 2 (an
// engine tree); frame 7 has feature 0 (the wreck, tilted, team 1) and feature 2
// (a tree, Gaia's team 2); frame 8 removes feature 0 and adds feature 3 (a wreck
// of team 0). The block starts with feature 2 (no event); the others are events.
void WriteFixtureFeatureDefs(Block& block)
{
	const auto defs = block.BeginFeatureDefs();
	defs[1] = {1, FEATURE_DEF_PRESENT | FEATURE_DEF_MODEL_KNOWN, 32, 32, 12, 20, 0, 0, {}, {}, {}};
	CopyString(defs[1].name, "armpw_dead");
	CopyString(defs[1].model, "armpw_dead.s3o");
	CopyString(defs[1].textures[0], "arm_wreck_color.dds");
	CopyString(defs[1].textures[1], "arm_wreck_other.dds");
	defs[2] = {2, FEATURE_DEF_PRESENT | FEATURE_DEF_TREE, 16, 16, 0, 0, 3, 0, {}, {}, {}};
	CopyString(defs[2].name, "treetype3");
	block.EndFeatureDefs();
}

FeatureRecord Feature(std::int32_t frame, std::uint16_t def, std::uint8_t team, float x, float y, float z,
	const PackedOrientation& q)
{
	FeatureRecord record{0, frame, def, team, 0, {x, y, z}, {q[0], q[1], q[2], q[3]}};
	return record;
}

void WriteFixtureInitialFeatures(FeatureTable& features)
{
	features.Write(2, Feature(0, 2, 2, 16.0f, 30.0f, 0.0f, PackHeading(0.0f)));
	features.EndFrame();
}

void WriteFixtureFeatures7(FeatureTable& features, EventRing& ring)
{
	features.Write(0, Feature(7, 1, 1, 8.0f, 20.0f, 8.0f, PackOrientation(Slope(0.25f))));
	features.EndFrame();
	const EventRecord events[] = {FeatureEvent(0, features.Slot(0), FEATURE_EVENT_CREATED)};
	ring.Publish(events);
}

void WriteFixtureFeatures8(FeatureTable& features, EventRing& ring)
{
	features.Remove(0, 8);
	features.Write(3, Feature(8, 1, 0, 0.0f, -10.0f, 8.0f, PackHeading(-1.0f)));
	features.EndFrame();
	const EventRecord events[] = {
		FeatureEvent(0, features.Slot(0), FEATURE_EVENT_REMOVED),
		FeatureEvent(3, features.Slot(3), FEATURE_EVENT_CREATED),
	};
	ring.Publish(events);
}

// A unit record turned to the given directions.
TeamStateRecord TeamState(float metal, bool dead = false)
{
	TeamStateRecord r{};
	r.flags = TEAM_STATE_PRESENT | (dead ? TEAM_STATE_DEAD : 0);
	r.unitCount = 12;
	for (std::size_t i = 0; i < RESOURCE_VALUES; ++i) {
		r.metal[i] = metal + static_cast<float>(i);
		r.energy[i] = 10.0f * metal + static_cast<float>(i);
	}
	return r;
}

PlayerRecord Player(std::uint32_t id, std::int32_t team, std::uint32_t flags, const char* name, float cpu)
{
	PlayerRecord r{};
	r.id = id;
	r.team = team;
	r.flags = PLAYER_PRESENT | flags;
	r.cpuUsage = cpu;
	r.ping = 120;
	r.rank = 3;
	CopyString(r.country, "SE");
	CopyString(r.name, name);
	return r;
}

const ViewPartHeader& PartAt(const Block& block, std::uint32_t partOffset)
{
	return *reinterpret_cast<const ViewPartHeader*>(block.Bytes().data() + HeaderOf(block).viewOffset + partOffset);
}

const std::uint8_t* PartBytes(const Block& block, std::uint32_t partOffset)
{
	return reinterpret_cast<const std::uint8_t*>(block.Bytes().data() + HeaderOf(block).viewOffset + partOffset +
		sizeof(ViewPartHeader));
}

// What the renderer does: ask for an ally team's view.
void WriteViewRequest(Block& block, std::uint32_t sequence, std::int32_t allyTeam)
{
	auto& in = RecordAt<ViewRequest>(block, HeaderOf(block).viewRequestOffset);
	in.sequence = sequence;
	in.allyTeam = allyTeam;
}

void WriteDetailsRequest(Block& block, std::uint32_t sequence, std::uint32_t unitId)
{
	auto& in = RecordAt<DetailsRequest>(block, HeaderOf(block).detailsRequestOffset);
	in.sequence = sequence;
	in.unitId = unitId;
}

int PrintTeamStates()
{
	Block block(SMALL);
	const auto& table = *reinterpret_cast<const TeamStateHeader*>(block.Bytes().data() + HeaderOf(block).teamStatesOffset);
	std::printf("count=%u recordBytes=%u recordsOffset=%u frame=%d\n", table.count, table.recordBytes, table.recordsOffset, table.frame);
	const TeamStateRecord two[] = {TeamState(1.0f), TeamState(2.0f, true)};
	const bool first = block.PublishTeamStates(5, two);
	const bool same = block.PublishTeamStates(6, two);
	const TeamStateRecord changed[] = {TeamState(1.0f), TeamState(3.0f, true)};
	const bool other = block.PublishTeamStates(7, changed);
	std::printf("written=%d unchanged=%d changed=%d sequence=%u frame=%d\n", first, same, other, table.sequence, table.frame);
	return 0;
}

int PrintPlayers()
{
	Block block(SMALL);
	const TableHeader& table = TableAt(block, HeaderOf(block).playersOffset);
	const PlayerRecord two[] = {Player(0, 0, PLAYER_ACTIVE, "red player", 0.25f), Player(1, 1, PLAYER_SPECTATOR, "watcher", 0.5f)};
	const bool first = block.PublishPlayers(two);
	const bool same = block.PublishPlayers(two);
	PlayerRecord changed[] = {two[0], two[1]};
	changed[0].cpuUsage = 0.75f;
	const bool other = block.PublishPlayers(changed);
	std::printf("count=%u recordBytes=%u written=%d unchanged=%d changed=%d sequence=%u\n", table.count,
		table.recordBytes, first, same, other, table.sequence);
	return 0;
}

int PrintView()
{
	Block block(SMALL);
	const ViewStatus& view = block.View();
	ViewRequest request{};
	const bool none = block.ReadNewViewRequest(request);
	WriteViewRequest(block, 2, 1);
	const bool read = block.ReadNewViewRequest(request);
	const bool again = block.ReadNewViewRequest(request);
	std::printf("none=%d read=%d allyTeam=%d again=%d\n", none, read, request.allyTeam, again);
	block.PublishViewStatus(request.allyTeam, 9, request.sequence);
	std::printf("status sequence=%u allyTeam=%d sinceFrame=%d requestSequence=%u\n", view.sequence, view.allyTeam,
		view.sinceFrame, view.requestSequence);
	const std::uint32_t ids[] = {1, 3, 9};
	const std::uint8_t flags[] = {VIEW_LOS | VIEW_PREV_LOS, VIEW_RADAR | VIEW_LEAVES_GHOST, VIEW_LOS};
	const std::uint32_t changed = block.PublishUnitFlags(9, 1, ids, flags);
	const std::uint32_t unchanged = block.PublishUnitFlags(10, 1, ids, flags);
	const std::uint8_t* bytes = PartBytes(block, view.unitFlagsOffset);
	std::printf("flags changed=%u then=%u unit1=%u unit3=%u frame=%d (id 9 is beyond the capacity)\n", changed, unchanged,
		bytes[1], bytes[3], PartAt(block, view.unitFlagsOffset).frame);
	const std::uint8_t cells[] = {GRID_LOS | GRID_AIR_LOS, GRID_RADAR};
	const bool grid = block.PublishGrid(9, 1, cells);
	const bool gridSame = block.PublishGrid(17, 1, cells);
	const bool gridOther = block.PublishGrid(17, 0, cells);
	const ViewPartHeader& gridPart = PartAt(block, view.gridOffset);
	std::printf("grid written=%d unchanged=%d otherTeam=%d frame=%d allyTeam=%d cells=%u,%u\n", grid, gridSame, gridOther,
		gridPart.frame, gridPart.allyTeam, PartBytes(block, view.gridOffset)[0], PartBytes(block, view.gridOffset)[1]);
	const RadarErrorRecord errors[] = {{3, {4.0f, 0.0f, -2.0f}}};
	const std::uint32_t radar = block.PublishRadarErrors(9, 1, errors);
	std::printf("radar written=%u count=%u\n", radar, PartAt(block, view.radarOffset).count);
	return 0;
}

int PrintGrid()
{
	// Line of sight 4x2 at mip 1, air line of sight 2x1 at mip 2, radar 4x2 at mip 1 with a jammer over cell 3.
	const std::uint16_t los[] = {1, 0, 0, 0, 0, 0, 0, 2};
	const std::uint16_t air[] = {0, 1};
	const std::uint16_t radar[] = {1, 1, 1, 1, 0, 0, 0, 0};
	const std::uint16_t jammer[] = {0, 0, 0, 1, 0, 0, 0, 0};
	const std::uint16_t sonar[] = {0, 0, 0, 0, 1, 0, 0, 0};
	GridLayers layers{{los, 4, 2, 1}, {air, 2, 1, 2}, {radar, 4, 2, 1}, {sonar, 4, 2, 1}, {jammer, 4, 2, 1}, {{}, 0, 0, 1}, false};
	GridMaker maker;
	std::uint8_t cells[8] = {};
	maker.Make(layers, cells);
	std::printf("cells=");
	for (const std::uint8_t c: cells)
		std::printf("%u ", c);
	std::printf("\n");
	layers.globalLos = true;
	maker.Make(layers, cells);
	std::printf("global=%u,%u\n", cells[1], cells[6]);
	return 0;
}

DetailsAnswer Answer(std::uint32_t unitId)
{
	DetailsAnswer a{};
	a.unitId = unitId;
	a.frame = 8;
	a.status = static_cast<std::uint32_t>(DetailsStatus::Ok);
	a.unitDefId = 2;
	a.team = 0;
	a.flags = DETAILS_FACTORY | DETAILS_BUILDER;
	a.health = 1500.0f;
	a.maxHealth = 2000.0f;
	a.experience = 0.5f;
	a.buildProgress = 1.0f;
	a.resources[1] = 2.5f;
	a.resources[3] = 30.0f;
	a.buildeeId = 1;
	a.buildeeDefId = 1;
	a.buildeeProgress = 0.25f;
	CopyString(a.humanName, "Bot Lab");
	CopyString(a.tooltip, "Produces Tech 1 Bots");
	CopyString(a.buildPic, "unitpics/ARMLAB.DDS");
	a.commandCount = 3;
	a.commandsWritten = 3;
	a.commands[0] = {-1, 0, 0, {}};
	a.commands[1] = {-1, 0, 0, {}};
	a.commands[2] = {10, 32, 3, {100.0f, 20.0f, 300.0f, 0.0f, 0.0f}};
	a.rallyCount = 1;
	a.rallyWritten = 1;
	a.commands[3] = {10, 0, 3, {400.0f, 30.0f, 500.0f, 0.0f, 0.0f}};
	return a;
}

int PrintDetails()
{
	Block block(SMALL);
	DetailsRequest request{};
	const bool none = block.ReadNewDetailsRequest(request);
	WriteDetailsRequest(block, 2, 7);
	const bool read = block.ReadNewDetailsRequest(request);
	std::printf("none=%d read=%d unitId=%u\n", none, read, request.unitId);
	DetailsAnswer answer = Answer(7);
	answer.requestSequence = request.sequence;
	block.PublishDetails(answer);
	const auto& out = *reinterpret_cast<const DetailsAnswer*>(block.Bytes().data() + HeaderOf(block).detailsOffset);
	std::printf("sequence=%u requestSequence=%u unitId=%u status=%u commandsOffset=%u commandBytes=%u commands=%u name=%s\n",
		out.sequence, out.requestSequence, out.unitId, out.status, out.commandsOffset, out.commandBytes, out.commandsWritten,
		out.humanName);
	return 0;
}

void WriteOrdersRequest(Block& block, std::uint32_t sequence, std::initializer_list<std::uint32_t> ids)
{
	auto& in = RecordAt<OrdersRequest>(block, HeaderOf(block).ordersRequestOffset);
	in.sequence = sequence;
	in.count = static_cast<std::uint32_t>(ids.size());
	std::copy(ids.begin(), ids.end(), in.unitIds);
}

// Unit 1 has a queue of 3 move orders and 2 rally orders, unit 2 a queue of
// `id` commands; no other unit exists.
std::optional<OrderCounts> FillTestOrders(std::uint32_t unitId, std::span<CommandRecord> records)
{
	if (unitId != 1 && unitId != 2)
		return std::nullopt;
	const std::size_t queue = unitId == 1 ? 3 : 200;
	const OrderCounts counts = ShareRecords(records.size(), queue, unitId == 1 ? 2 : 0);
	for (std::uint32_t i = 0; i < counts.commandsWritten + counts.rallyWritten; ++i)
		records[i] = {10, 0, 3, {static_cast<float>(unitId), static_cast<float>(i), 0.0f, 0.0f, 0.0f}};
	return counts;
}

const OrdersAnswer& OrdersOf(const Block& block)
{
	return *reinterpret_cast<const OrdersAnswer*>(block.Bytes().data() + HeaderOf(block).ordersOffset);
}

void PrintOrdersAnswer(const OrdersAnswer& a)
{
	std::printf("sequence=%u requestSequence=%u frame=%d count=%u records=%u poolOffset=%u capacity=%u\n", a.sequence,
		a.requestSequence, a.frame, a.count, a.recordsWritten, a.poolOffset, a.poolCapacity);
	for (std::uint32_t i = 0; i < a.count; ++i) {
		const OrdersEntry& e = a.entries[i];
		std::printf("unit=%u status=%u first=%u written=%u count=%u rally=%u/%u\n", e.unitId, e.status, e.first,
			e.commandsWritten, e.commandCount, e.rallyWritten, e.rallyCount);
	}
}

// A request for units 1, 5 and 2, answered at once, not again before 10
// frames, then again; a request for none stops the answers.
int PrintOrders()
{
	Block block(SMALL);
	Orders orders(FillTestOrders);
	const bool none = orders.Poll(block, 1);
	WriteOrdersRequest(block, 2, {1, 5, 2});
	const bool first = orders.Poll(block, 1);
	PrintOrdersAnswer(OrdersOf(block));
	const bool early = orders.Poll(block, 10);
	const bool again = orders.Poll(block, 11);
	WriteOrdersRequest(block, 4, {});
	const bool stop = orders.Poll(block, 12);
	const bool after = orders.Poll(block, 40);
	std::printf("none=%d first=%d early=%d again=%d stop=%d after=%d answers=%u count=%u\n", none, first, early, again,
		stop, after, orders.answers, OrdersOf(block).count);
	return 0;
}

int PrintShare()
{
	for (const auto [capacity, queue, rally]: {std::array<std::size_t, 3>{112, 3, 2}, {112, 200, 2}, {112, 200, 40},
			 {4, 10, 10}, {32, 0, 0}}) {
		const OrderCounts c = ShareRecords(capacity, queue, rally);
		std::printf("capacity=%zu queue=%zu rally=%zu: written=%u rally=%u\n", capacity, queue, rally, c.commandsWritten,
			c.rallyWritten);
	}
	std::printf("perUnit 1=%zu 18=%zu 64=%zu\n", RecordsPerUnit(1), RecordsPerUnit(18), RecordsPerUnit(64));
	return 0;
}

// The fixture's team states, players, a view of ally team 1 from
// frame 8, the details of unit 1 answering request 3, and the orders of
// units 1 and 3 (none) at frame 8.
void WriteTeamsAndDetails(Block& block)
{
	const TeamStateRecord states[] = {TeamState(100.0f), TeamState(200.0f, true)};
	block.PublishTeamStates(8, states);
	const PlayerRecord players[] = {Player(0, 0, PLAYER_ACTIVE | PLAYER_FROM_DEMO, "red player", 0.25f),
		Player(1, 1, PLAYER_SPECTATOR, "watcher", 0.5f)};
	block.PublishPlayers(players);
	WriteViewRequest(block, 2, 1);
	ViewRequest request{};
	block.ReadNewViewRequest(request);
	block.PublishViewStatus(1, 8, request.sequence);
	const std::uint32_t ids[] = {1, 3};
	const std::uint8_t flags[] = {VIEW_RADAR | VIEW_PREV_LOS, VIEW_LOS | VIEW_RADAR | VIEW_PREV_LOS | VIEW_CONT_RADAR | VIEW_LEAVES_GHOST};
	block.PublishUnitFlags(8, 1, ids, flags);
	const std::uint8_t cells[] = {GRID_LOS | GRID_AIR_LOS | GRID_RADAR, GRID_RADAR | GRID_SONAR};
	block.PublishGrid(8, 1, cells);
	const RadarErrorRecord errors[] = {{1, {6.0f, 0.5f, -3.0f}}};
	block.PublishRadarErrors(8, 1, errors);
	WriteDetailsRequest(block, 4, 1);
	DetailsRequest details{};
	block.ReadNewDetailsRequest(details);
	DetailsAnswer answer = Answer(1);
	answer.requestSequence = details.sequence;
	block.PublishDetails(answer);
	WriteOrdersRequest(block, 2, {1, 3});
	Orders(FillTestOrders).Poll(block, 8);
}

// A team's running statistics, its damage and units from `scale`.
TeamStatisticsRecord Statistics(float scale)
{
	TeamStatisticsRecord r{};
	r.flags = TEAM_STATISTICS_PRESENT;
	r.metalUsed = 10.0f * scale;
	r.energyProduced = 100.0f * scale;
	r.damageDealt = 250.0f * scale;
	r.damageReceived = 125.0f * scale;
	r.unitsProduced = static_cast<std::int32_t>(4 * scale);
	r.unitsKilled = static_cast<std::int32_t>(scale);
	return r;
}

int PrintTeamStatistics()
{
	Block block(SMALL);
	const auto& table =
		*reinterpret_cast<const TeamStatisticsHeader*>(block.Bytes().data() + HeaderOf(block).teamStatisticsOffset);
	const TeamStatisticsRecord two[] = {Statistics(1.0f), Statistics(2.0f)};
	const bool first = block.PublishTeamStatistics(30, two);
	const bool same = block.PublishTeamStatistics(60, two);
	const TeamStatisticsRecord changed[] = {Statistics(1.0f), Statistics(3.0f)};
	const bool other = block.PublishTeamStatistics(90, changed);
	std::printf("written=%d unchanged=%d changed=%d sequence=%u frame=%d\n", first, same, other, table.sequence, table.frame);
	return 0;
}

void PrintEventRecords(const Block& block)
{
	const Header& h = HeaderOf(block);
	const auto& log = *reinterpret_cast<const GameEventLogHeader*>(block.Bytes().data() + h.gameEventsOffset);
	const auto* records = reinterpret_cast<const GameEventRecord*>(block.Bytes().data() + h.gameEventsOffset + log.recordsOffset);
	for (std::uint32_t i = 0; i < log.count; ++i)
		std::printf("frame=%d kind=%u team=%u allyTeam=%u def=%u unit=%u\n", records[i].frame, records[i].kind,
			records[i].team, records[i].allyTeam, records[i].def, records[i].unitId);
	std::printf("count=%u lost=%u sequence=%u\n", log.count, log.lost, log.sequence);
}

// The marker rules: an ally team's first tier 2 and tier 3 unit (a tier skipped
// is marked too), commanders, launches, a team out and its ally team with it;
// the log keeps what fits (SMALL: 3) and counts the rest.
int PrintGameLog()
{
	Block block(SMALL);
	GameLog log(2);
	log.UnitFinished(10, {0, 0}, 5, 1, 100); // tier 1: nothing
	log.UnitFinished(11, {1, 1}, 6, 2, 101);
	log.UnitFinished(12, {1, 1}, 6, 2, 102); // a second tier 2: nothing
	std::printf("pending=%zu\n", log.Pending().size());
	std::printf("published=%u\n", log.Publish(block));
	log.UnitFinished(20, {0, 0}, 7, 3, 103); // tier 3 first: tier 2 and 3 at once
	log.CommanderDestroyed(21, {0, 0}, 8, 104);
	log.NuclearLaunch(22, {1, 1}, 9);
	log.TeamDied(23, {0, 0}, true);
	std::printf("published=%u\n", log.Publish(block));
	PrintEventRecords(block);
	return 0;
}

int PrintParams()
{
	const char* separator = "";
	for (const char* v: {"1", "true", "0", "false", ""}) {
		std::printf("%sflag(%s)=%d", separator, v, ParamFlag(v));
		separator = " ";
	}
	std::printf("\n");
	separator = "";
	for (const char* v: {"2", "3.0", "", "x", "-1"}) {
		std::printf("%snumber(%s)=%u", separator, v, ParamNumber(v));
		separator = " ";
	}
	std::printf("\n");
	return 0;
}

// A unit definition's tech level and commander flag, a nuclear weapon,
// the teams' statistics at frame 8 and two game events.
void WriteStatisticsAndEvents(Block& block)
{
	const TeamStatisticsRecord statistics[] = {Statistics(1.0f), Statistics(2.0f)};
	block.PublishTeamStatistics(8, statistics);
	GameLog log(2);
	log.UnitFinished(8, {1, 1}, 2, 2, 3);
	log.TeamDied(8, {0, 0}, true);
	log.Publish(block);
}

UnitRecord Tilted(UnitRecord record, const Directions& directions)
{
	const PackedOrientation q = PackOrientation(directions);
	std::copy(q.begin(), q.end(), record.orientation);
	return record;
}

// The fixture: heightmap 3x2, frame 7 with two units, frame 8 with one moved
// (both times being built) and one destroyed, a camera read back at frame 8,
// the two units' pieces, two weapon definitions, three projectiles and three
// events, orientations, health and build progress, two feature definitions and
// three features with their events, two icon types (the definitions' iconType)
// and a builder at work in frame 8, team states, players, a view and a unit's
// details (WriteTeamsAndDetails), tech levels, a commander, a nuclear weapon, team
// statistics and game events (WriteStatisticsAndEvents), a terrain change at
// frame 8 (WriteFixtureTerrain), the frames' epoch (1, from the
// first publish) in the playback status and on the events, and two sound items
// and a Sound event (the frame 8 explosion's hit).
// A crater at frame 8: the middle column lowered, the rectangle logged.
void WriteFixtureTerrain(Block& block)
{
	const float heights[] = {-10.0f, 4.0f, 20.0f, 30.0f, 24.0f, 50.0f};
	TerrainLog terrain;
	terrain.Changed(1, 0, 1, 1);
	terrain.Publish(block, 8, heights);
}

int WriteFixture(const char* path)
{
	Block block(FIXTURE);
	ProjectileTable table(block);
	EventRing ring(block);
	FeatureTable features(block);
	WriteFixtureFeatureDefs(block);
	WriteFixtureInitialFeatures(features);
	const auto weapons = block.BeginWeaponDefs();
	weapons[0] = WeaponDef(0, ShotKind::Cannon, 0xff20c0ffu, 48.0f, "armham_cannon");
	weapons[1] = WeaponDef(1, ShotKind::Missile, 0xff4080ffu, 24.0f, "armrock_missile");
	weapons[2] = WeaponDef(2, ShotKind::Cannon, 0xffffffffu, 64.0f, "armbanth_banthfootstep");
	weapons[2].flags |= WEAPON_HARMLESS;
	weapons[1].flags |= WEAPON_NUCLEAR;
	weapons[1].flags |= WEAPON_MODEL;
	CopyString(weapons[1].model, "cormissile.s3o");
	block.EndWeaponDefs();
	IconType bot;
	bot.name = "armpw";
	bot.bitmap = "icons/bot_t1.png";
	bot.size = 1.25f;
	bot.radiusAdjust = true;
	const IconTypes icons({bot});
	icons.Fill(block.BeginIconTypes());
	block.EndIconTypes();
	const auto defs = block.BeginUnitDefs();
	defs[1] = UnitDef(1, 16, 20, "armpw");
	defs[1].iconType = icons.IndexOf("armpw");
	defs[2] = UnitDef(2, 48, 40, "armlab");
	defs[2].iconType = icons.IndexOf("armlab"); // not an icon type: the default
	defs[1].techLevel = 1;
	defs[2].techLevel = 2;
	defs[2].flags |= DEF_COMMANDER;
	block.EndUnitDefs();
	const auto teams = block.BeginTeams();
	teams[0] = Team(0, 0xff0000ffu, "red player");
	teams[1] = Team(1, 0xffff0000u, "blue player");
	teams[1].flags |= TEAM_AI;
	block.EndTeams();
	const float heights[] = {-10.0f, 10.0f, 20.0f, 30.0f, 40.0f, 50.0f};
	block.PublishMap(heights, Map(), Lighting(), Ground(), Water());
	block.NextFrame(7); // the first frame: epoch 1
	auto records = block.BeginFrame(7);
	records[0] = Unit(1, 12, 0, FLAG_CREATED | FLAG_BEING_BUILT, 8.0f, 10.0f, 16.0f, 0.5f, 0.125f, 0.25f);
	records[1] = Tilted(Unit(3, 40, 1, 0, 24.0f, 5.0f, 0.0f, 0.0f, 0.75f), Slope(0.5f));
	WriteFixtureShots7(block, table, ring);
	WriteFixtureFeatures7(features, ring); // after the shots, as the exporter writes them
	block.EndFrame(2, {0, 0, 3});
	block.NextFrame(8);
	records = block.BeginFrame(8);
	records[0] = Unit(1, 12, 0, FLAG_BEING_BUILT, 12.0f, 11.0f, 16.0f, 0.75f, 0.25f, 0.5f);
	records[1] = Tilted(Unit(3, 40, 1, FLAG_DESTROYED, 24.0f, 5.0f, 0.0f, 0.0f, 0.0f), Slope(0.5f));
	WriteFixtureShots8(table, ring);
	WriteFixtureFeatures8(features, ring);
	const BuilderRecord builders[] = {Builder(1, BuildAction::Repair, 3, 24.0f)};
	block.PublishBuilders(8, builders);
	block.EndFrame(2, {1, 2, 2}); // the pieces of frame 8: one record of unit 1, unit 3 emptied; two slots written
	WriteCamera(block, 2, 100.0f);
	CameraRecord camera{};
	block.ReadNewCamera(camera);
	block.EchoCamera(camera, 8);
	block.PublishPlaybackStatus({0, 8, 2.0f, 2.0f, 0, 0, block.Epoch(), block.EpochPublish()});
	block.PublishAssetResponse({0, 4, static_cast<std::uint32_t>(AssetStatus::Ok), 12, -4096, {}});
	WriteFixturePieces(block);
	WriteTeamsAndDetails(block);
	WriteStatisticsAndEvents(block);
	WriteFixtureSounds(block);
	WriteFixtureTerrain(block);
	std::ofstream(path, std::ios::binary).write(reinterpret_cast<const char*>(block.Bytes().data()), block.Bytes().size());
	return 0;
}

} // namespace

int main(int argc, char** argv)
{
	const std::string command = argc > 1 ? argv[1] : "";
	if (command == "header") return PrintHeader();
	if (command == "frames") return PrintFrames();
	if (command == "camera") return PrintCamera();
	if (command == "tables") return PrintTables();
	if (command == "playback") return PrintPlayback();
	if (command == "epochs") return PrintEpochs();
	if (command == "asset") return PrintAsset();
	if (command == "strings") return PrintStrings();
	if (command == "lighting") return PrintLighting();
	if (command == "quantise") return PrintQuantise();
	if (command == "pool") return PrintPool();
	if (command == "slots") return PrintSlots();
	if (command == "projectiles") return PrintProjectiles();
	if (command == "predict") return PrintPredict();
	if (command == "events") return PrintEvents();
	if (command == "kinds") return PrintKinds();
	if (command == "harmless") return PrintHarmless();
	if (command == "orientation") return PrintOrientation();
	if (command == "features") return PrintFeatures();
	if (command == "icons") return PrintIcons();
	if (command == "builders") return PrintBuilders();
	if (command == "fixture" && argc == 3) return WriteFixture(argv[2]);
	if (command == "ground") return PrintGround();
	if (command == "water") return PrintWater();
	if (command == "terrain") return PrintTerrain();
	if (command == "teamstates") return PrintTeamStates();
	if (command == "teamstatistics") return PrintTeamStatistics();
	if (command == "gamelog") return PrintGameLog();
	if (command == "params") return PrintParams();
	if (command == "players") return PrintPlayers();
	if (command == "view") return PrintView();
	if (command == "grid") return PrintGrid();
	if (command == "details") return PrintDetails();
	if (command == "orders") return PrintOrders();
	if (command == "share") return PrintShare();
	if (command == "sounds") return PrintSounds();
	std::fprintf(stderr, "usage: %s header|frames|camera|tables|playback|epochs|asset|strings|lighting|quantise|pool|slots|projectiles|predict|events|kinds|harmless|orientation|features|icons|builders|ground|teamstates|players|view|grid|details|orders|share|sounds|water|terrain|fixture <file>\n", argv[0]);
	return 2;
}
