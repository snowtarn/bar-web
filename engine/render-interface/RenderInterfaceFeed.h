// The render interface's feed: what the engine's call-ins and simulation frames publish into a
// RenderInterface::Block, read through the spring/ layer (engine-free). It only reads simulation
// state; it changes none. engine/recoil/render-interface/RenderInterfaceExporter.cpp hands it the
// call-ins (as ids and plain values) and serves the channels back into the engine (playback,
// assets, commands).
#pragma once

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceBuilders.h"
#include "RenderInterfaceDetails.h"
#include "RenderInterfaceFeatures.h"
#include "RenderInterfaceGameLog.h"
#include "RenderInterfaceOrders.h"
#include "RenderInterfaceOrientation.h"
#include "RenderInterfaceProjectiles.h"
#include "RenderInterfaceSounds.h"
#include "RenderInterfaceTables.h"
#include "RenderInterfaceTerrain.h"
#include "RenderInterfaceUnitPieces.h"
#include "RenderInterfaceView.h"

#include <chrono>
#include <cstdint>
#include <memory>
#include <vector>

namespace RenderInterface {

class Feed {
public:
	Feed();

	bool Allocated() const { return block != nullptr; }
	Block& GetBlock() { return *block; }
	// Makes the block and publishes the tables, the map and the units there are (once).
	void Allocate();

	// The engine's call-ins.
	void UnitCreated(int unit, bool byBuilder);
	void UnitFinished(int unit);
	void UnitDestroyed(int unit);
	void RenderUnitDestroyed(int unit); // the unit is about to be deleted (still readable)
	void TeamDied(int team);
	void FeatureCreated(int feature);
	void FeatureDestroyed(int feature);
	void FeatureMoved(int feature);
	void ProjectileCreated(int projectile); // synced projectiles only
	void ProjectileDestroyed(int projectile);
	void Explosion(const Spring::Explosion& explosion);
	void HeightMapChanged(int x1, int z1, int x2, int z2) { terrain.Changed(x1, z1, x2, z2); }

	// After a simulation frame, once the block exists: publishes the frame. start: when the
	// call-in began (for the timing).
	void PublishFrame(int frame, std::chrono::steady_clock::time_point start);
	// On every draw tick, once the block exists: answers the requests on the block (view,
	// details, orders).
	void Poll();
	void GameOver();
	void LogTiming(const char* when);

private:
	std::uint32_t WriteUnits(std::span<UnitRecord> records);
	UnitRecord RecordOf(int unit, std::uint8_t flags);
	void PublishModel(int unit);
	void PublishTeamColours();
	std::uint32_t PublishTeamStates(int frame);
	std::uint32_t PublishPlayers(int frame);
	std::uint32_t PublishGameStatistics(int frame);
	void PublishTables(const Dimensions& dims, const IconTypes& icons);
	void PollCamera(int frame);
	void LogAllocation(const Dimensions& dims) const;

	std::unique_ptr<Block> block;
	std::unique_ptr<UnitPieces> pieces;
	std::unique_ptr<Projectiles> shots;
	std::unique_ptr<Features> features;
	std::unique_ptr<Sounds> sounds;         // after shots: its events go into their ring
	Builders builders;
	TerrainLog terrain;                     // the heightmap's rectangles changed this frame
	std::uint64_t builderRecords = 0;       // builder records written, all frames
	std::uint32_t maxBuilders = 0;          // in one frame
	std::unique_ptr<OrientationCache> orientations; // per unit id
	std::vector<std::uint8_t> pendingFlags; // per unit id, until its next record
	std::vector<UnitRecord> removed;        // units deleted since the last frame
	std::vector<bool> modelKnown;           // per unit definition id: its model's fields are published
	std::vector<std::uint32_t> teamColours; // as last published
	std::vector<TeamStateRecord> teamStates; // made each frame
	std::vector<PlayerRecord> players;      // made once a second
	std::vector<TeamStatisticsRecord> teamStatistics; // made once a second
	std::unique_ptr<GameLog> gameLog;       // the playback bar's markers
	std::vector<std::uint32_t> techLevels;  // per unit definition, as published
	std::vector<bool> commanders;           // per unit definition
	std::vector<bool> nuclearWeapons;       // per weapon definition
	View view;                              // one ally team's line of sight, on request
	Details details;                        // one unit's details, on request
	Orders orders;                          // several units' orders, on request
	struct PhaseSeconds {
		double pieces = 0.0;
		double units = 0.0;
		double shots = 0.0;
		double features = 0.0;
		double builders = 0.0;
		double teams = 0.0;   // team states and players
		double view = 0.0;    // unit flags, radar errors and grids in GameFramePost
	} phases;
	std::vector<std::uint32_t> feedBytes;   // per frame: the slot's header and records, pieces and shots written
	double publishSeconds = 0.0;
	double maxPublishSeconds = 0.0;
	std::uint64_t publishedFrames = 0;
	std::uint32_t camerasRead = 0;
	int lastCameraLogFrame = -1;
};

} // namespace RenderInterface
