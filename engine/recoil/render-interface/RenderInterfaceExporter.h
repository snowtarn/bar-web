// The engine side of the render interface: an event client that hands the engine's call-ins to
// the feed (render-interface/RenderInterfaceFeed.h) as ids and plain values, and on every draw tick
// (Update, also while paused) serves the channels back into the engine: playback requests go to
// the engine's speed and pause commands, asset requests are read from the engine's archives, and
// the command ring's messages (live play) go to the engine's selection and orders.
#pragma once

#include "RenderInterfaceAnswerOutbox.h"
#include "RenderInterfaceCommandInbox.h"
#include "RenderInterfaceControl.h"
#include "RenderInterfaceFeed.h"
#include "RenderInterfaceUi.h"

#include "System/EventClient.h"

#include <cstdint>
#include <vector>

namespace RenderInterface {

class Exporter : public CEventClient {
public:
	explicit Exporter(Locator& locator);

	bool WantsEvent(const std::string& eventName) override;
	bool GetFullRead() const override { return true; }
	int GetReadAllyTeam() const override { return AllAccessTeam; }

	void UnitCreated(const CUnit* unit, const CUnit* builder) override;
	void UnitFinished(const CUnit* unit) override;                                   // tiers
	void UnitDestroyed(const CUnit* unit, const CUnit* attacker, int weaponDefID) override; // commanders
	void TeamDied(int teamID) override;
	void RenderUnitDestroyed(const CUnit* unit) override;
	void FeatureCreated(const CFeature* feature) override;
	void FeatureDestroyed(const CFeature* feature) override;
	void FeatureMoved(const CFeature* feature, const float3& oldPos) override;
	void ProjectileCreated(const CProjectile* projectile) override;
	void ProjectileDestroyed(const CProjectile* projectile) override;
	// Records the explosion; returns false, so it never suppresses anything.
	bool Explosion(int weaponDefId, const WeaponDef* weaponDef, const CExplosionParams& params) override;
	void GameFramePost(int frame) override;
	void GameOver(const std::vector<unsigned char>& winningAllyTeams) override;
	void Update() override;
	// A rectangle of the heightmap changed (seam S29, through BarRenderInterfaceHeightMapChanged).
	void HeightMapChanged(int x1, int z1, int x2, int z2) { feed.HeightMapChanged(x1, z1, x2, z2); }

private:
	void Allocate();
	void PaceWhilePaused();
	void PollPlayback();
	void PollCommands();
	void LogCommands(std::size_t count, std::uint32_t lastSequence, std::uint32_t refused, std::size_t selected);
	void PublishPlayback();
	void PollAsset();
	void ReleaseAsset();

	Locator& locator;
	Feed feed;
	CommandInbox commands;                  // the command ring beside the block (live play)
	AnswerOutbox answers;                   // the answer ring beside the block (live play)
	UiBridge ui;                            // the UI channel beside the block (live play)
	bool skipLobbySettled = false;          // the RenderInterfaceSkipLobby setting has been applied
	bool luaUISettled = false;              // the RenderInterfaceLuaUI setting has been applied
	QuitAfterGameOver quit;                 // with LuaUI off, the engine's end after the game's
	std::uint32_t playbackApplied = 0;      // the last PlaybackRequest's sequence
	float maxSpeed = 0.0f;                  // the replay's speed cap, as raised (0: not read yet)
	PlaybackStatus playback{};              // as last published
	double pausedTickAt = 0.0;              // WallSeconds of the last update while paused (PaceWhilePaused)
	std::vector<std::uint8_t> asset;        // the bytes of the last asset asked for, until the renderer releases them
	std::uint32_t assetSequence = 0;        // the request they answer
	// The commands applied since the last commands line (PollCommands): a line every tick with a
	// camera or input message was over half of a long game's log.
	struct CommandTally {
		std::size_t messages = 0;
		std::uint32_t refused = 0;
		std::uint32_t lastSequence = 0;
		double loggedAt = -1.0;             // WallSeconds of the last line (< 0: none yet)
	};
	CommandTally commandTally;
};

} // namespace RenderInterface
