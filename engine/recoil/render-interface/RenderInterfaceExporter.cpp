#include "RenderInterfaceExporter.h"
#include "RenderInterfaceInput.h"
#include "RenderInterfaceUiEngine.h"

#include "Game/GameHelper.h"
#include "Game/GameSetup.h"
#include "Map/Ground.h"
#include "Sim/Features/Feature.h"
#include "Sim/Misc/GlobalSynced.h"
#include "Sim/Projectiles/ExplosionGenerator.h"
#include "Sim/Projectiles/Projectile.h"
#include "Sim/Units/Unit.h"
#include "Sim/Weapons/WeaponDef.h"
#include "System/EventHandler.h"
#include "System/Log/ILog.h"

#include <atomic>
#include <chrono>
#include <thread>

#ifdef __EMSCRIPTEN__
#include <emscripten/heap.h>
#endif

namespace RenderInterface {

namespace {

// After the engine's own clients; the order only decides when we are called.
constexpr int EVENT_ORDER = 20000;
constexpr double COMMAND_LOG_SECONDS = 10.0; // at most one commands line per 10 s

// Whether the players place their start themselves (startpostype 2) and no frame has run yet.
bool PlacingStart()
{
	return gs->PreSimFrame() && gameSetup != nullptr && gameSetup->startPosType == CGameSetup::StartPos_ChooseInGame;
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

// Wall time in seconds on a steady clock (only differences mean anything).
double WallSeconds()
{
	return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

double SecondsSince(std::chrono::steady_clock::time_point start)
{
	return std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
}

// As CGameHelper::Explosion chooses a weapon's wet hit sound: the explosion is in or under water.
bool Wet(const float3& pos)
{
	const unsigned flags = CCustomExplosionGenerator::GetFlagsFromHeight(pos.y, CGround::GetHeightReal(pos));
	return (flags & (CCustomExplosionGenerator::CEG_SPWF_WATER | CCustomExplosionGenerator::CEG_SPWF_UNDERWATER)) != 0;
}

// As CExplosionGeneratorHandler::PredictExplosionVisible finds an explosion that is visible
// whoever looks and wherever it is (that function itself says yes to every spectator).
bool SeenByAll(const CExplosionParams& params)
{
	if (params.weaponDef == nullptr)
		return false;
	if (params.weaponDef->visuals.alwaysVisible)
		return true;
	const auto* generator = dynamic_cast<const CCustomExplosionGenerator*>(
		explGenHandler.GetGenerator(params.weaponDef->impactExplosionGeneratorID));
	if (generator == nullptr)
		return false;
	using Generator = CCustomExplosionGenerator;
	const unsigned hit = params.hitObject.HasStored<CUnit>() ? Generator::CEG_SPWF_UNIT : Generator::CEG_SPWF_NO_UNIT;
	const unsigned place = Generator::GetFlagsFromHeight(params.pos.y, CGround::GetHeightReal(params.pos));
	return (generator->CommonVisibleFlags(place | hit) & Generator::CEG_SPWF_ALWAYS_VISIBLE) != 0;
}

// The call-in's explosion as plain values.
Spring::Explosion ExplosionOf(const CExplosionParams& params)
{
	Spring::Explosion explosion{};
	explosion.weaponDefID = params.weaponDef != nullptr ? params.weaponDef->id : -1;
	explosion.position = {params.pos.x, params.pos.y, params.pos.z};
	explosion.damageAreaOfEffect = params.damageAreaOfEffect;
	explosion.wet = Wet(params.pos);
	explosion.seenByAll = SeenByAll(params);
	if (params.owner != nullptr) {
		explosion.ownerID = params.owner->id;
		explosion.ownerTeam = params.owner->team;
	}
	return explosion;
}

} // namespace

Exporter::Exporter(Locator& locator)
	: CEventClient("[RenderInterface]", EVENT_ORDER, false)
	, locator(locator)
{
	eventHandler.AddClient(this);
}

bool Exporter::WantsEvent(const std::string& eventName)
{
	return eventName == "GameFramePost" || eventName == "UnitCreated" || eventName == "RenderUnitDestroyed" ||
		eventName == "ProjectileCreated" || eventName == "ProjectileDestroyed" || eventName == "Explosion" ||
		eventName == "FeatureCreated" || eventName == "FeatureDestroyed" || eventName == "FeatureMoved" ||
		eventName == "GameOver" || eventName == "Update" ||
		eventName == "UnitFinished" || eventName == "UnitDestroyed" || eventName == "TeamDied";
}

void Exporter::UnitCreated(const CUnit* unit, const CUnit* builder)
{
	feed.UnitCreated(unit->id, builder != nullptr);
}

void Exporter::UnitFinished(const CUnit* unit)
{
	feed.UnitFinished(unit->id);
}

void Exporter::UnitDestroyed(const CUnit* unit, const CUnit*, int)
{
	feed.UnitDestroyed(unit->id);
}

void Exporter::TeamDied(int teamID)
{
	feed.TeamDied(teamID);
}

void Exporter::RenderUnitDestroyed(const CUnit* unit)
{
	feed.RenderUnitDestroyed(unit->id);
}

void Exporter::FeatureCreated(const CFeature* feature)
{
	feed.FeatureCreated(feature->id);
}

void Exporter::FeatureDestroyed(const CFeature* feature)
{
	feed.FeatureDestroyed(feature->id);
}

void Exporter::FeatureMoved(const CFeature* feature, const float3&)
{
	feed.FeatureMoved(feature->id);
}

void Exporter::ProjectileCreated(const CProjectile* projectile)
{
	if (projectile->synced) // unsynced projectiles have ids of their own
		feed.ProjectileCreated(projectile->id);
}

void Exporter::ProjectileDestroyed(const CProjectile* projectile)
{
	if (projectile->synced)
		feed.ProjectileDestroyed(projectile->id);
}

bool Exporter::Explosion(int, const WeaponDef*, const CExplosionParams& params)
{
	if (feed.Allocated())
		feed.Explosion(ExplosionOf(params));
	return false;
}

void Exporter::GameFramePost(int frame)
{
	const auto start = std::chrono::steady_clock::now();
	if (!feed.Allocated())
		Allocate();
	if (feed.GetBlock().NextFrame(frame))
		PublishPlayback(); // a new epoch, said before anything of the frame is published
	feed.PublishFrame(frame, start);
}

void Exporter::GameOver(const std::vector<unsigned char>&)
{
	feed.GameOver();
	quit.GameOver(WallSeconds());
}

void Exporter::Update()
{
	if (!settingsApplied)
		ApplySettings();
	settingsApplied = true;
	quit.Update(WallSeconds());
	if (!feed.Allocated() && PlacingStart())
		Allocate(); // a page shows the map and takes the player's start before the first frame
	if (!feed.Allocated())
		return;
	PollPlayback();
	feed.Poll();
	PollCommands();
	BindUiBridge(ui);
	ui.SetActiveCommand(ActiveGuiCommand());
	ReleaseAsset();
	PollAsset();
	PaceUpdate();
}

// The feed's block, and the addresses of it and of the channels beside it for the page.
void Exporter::Allocate()
{
	feed.Allocate();
	Block& block = feed.GetBlock();
	locator.blockBytes = static_cast<std::uint32_t>(block.Bytes().size());
	locator.commandsAddress = reinterpret_cast<std::uintptr_t>(&commands.Ring());
	locator.answersAddress = reinterpret_cast<std::uintptr_t>(&answers.Ring());
	locator.uiAddress = reinterpret_cast<std::uintptr_t>(&ui.Channel());
	std::atomic_ref<std::uint64_t>(locator.blockAddress).store(
		reinterpret_cast<std::uintptr_t>(block.Bytes().data()), std::memory_order_release);
}

// Sleeps until the update may end (RenderInterfacePace.h). The sleep after a simulation frame
// (CGame::SimFrame's) is the engine's own and stays.
void Exporter::PaceUpdate()
{
	const double wait = pace.SecondsToWait(WallSeconds(), playback.paused != 0);
	if (wait > 0.0)
		std::this_thread::sleep_for(std::chrono::duration<double>(wait));
	pace.Updated(WallSeconds());
}

// Applies the command ring's new messages and publishes the engine's selection
// (every tick: LuaUI may change the selection too), and the chunks of answers
// that fit into the answer ring.
void Exporter::PollCommands()
{
	const std::vector<CommandMessage> messages = commands.Take();
	std::uint32_t refused = 0;
	for (const CommandMessage& message: messages) {
		const Applied applied = ApplyAction(ActionOf(message), ui);
		refused += applied.done ? 0 : 1;
		if (applied.clickCommand)
			commands.NoteClick(*applied.clickCommand);
		if (applied.key)
			commands.PublishKey(message.sequence, applied.key->micros, applied.key->actions);
		if (applied.answer)
			answers.Queue(static_cast<std::uint32_t>(message.commandId), *applied.answer);
	}
	commands.Refuse(refused);
	const std::vector<std::uint32_t> selected = SelectedUnitIds();
	commands.Publish(selected);
	answers.Publish();
	if (!messages.empty())
		LogCommands(messages.size(), messages.back().sequence, refused, selected.size());
}

// Adds the tick's commands to the tally, and logs the tally at most every COMMAND_LOG_SECONDS.
void Exporter::LogCommands(std::size_t count, std::uint32_t lastSequence, std::uint32_t refused, std::size_t selected)
{
	CommandTally& tally = commandTally;
	tally.messages += count;
	tally.refused += refused;
	tally.lastSequence = lastSequence;
	const double now = WallSeconds();
	if (tally.loggedAt >= 0.0 && now - tally.loggedAt < COMMAND_LOG_SECONDS)
		return;
	LOG("[RenderInterface] commands: %zu applied up to %u, %u refused, %zu selected", tally.messages,
		tally.lastSequence, tally.refused, selected);
	tally = CommandTally{};
	tally.loggedAt = now;
}

void Exporter::PollPlayback()
{
	PlaybackRequest request{};
	if (feed.GetBlock().ReadNewPlayback(request)) {
		ApplyPlayback(request, maxSpeed);
		playbackApplied = request.sequence;
	}
	PublishPlayback();
}

// The playback status, if a field of it changed.
void Exporter::PublishPlayback()
{
	const PlaybackStatus now = CurrentPlayback(playbackApplied, feed.GetBlock().Epoch(), feed.GetBlock().EpochPublish());
	if (SamePlayback(now, playback))
		return;
	playback = now;
	feed.GetBlock().PublishPlaybackStatus(now);
}

void Exporter::PollAsset()
{
	std::string path;
	std::uint32_t sequence = 0;
	if (!feed.GetBlock().ReadNewAssetRequest(path, sequence))
		return;
	const auto start = std::chrono::steady_clock::now();
	const double heapBefore = HeapMiB();
	const AssetStatus status = ReadAsset(path, asset);
	const bool ok = status == AssetStatus::Ok;
	AssetResponse response{};
	response.requestSequence = sequence;
	response.status = static_cast<std::uint32_t>(status);
	response.byteLength = ok ? static_cast<std::uint32_t>(asset.size()) : 0;
	response.dataOffset = ok ? feed.GetBlock().OffsetOf(asset.data()) : 0;
	feed.GetBlock().PublishAssetResponse(response);
	assetSequence = sequence;
	LOG("[RenderInterface] asset request %u: %s, status %u, %u bytes, read in %.1f ms, heap %.0f -> %.0f MiB", sequence,
		path.c_str(), response.status, response.byteLength, SecondsSince(start) * 1e3, heapBefore, HeapMiB());
}

// The renderer has copied the last answer: give its bytes back to the allocator.
void Exporter::ReleaseAsset()
{
	if (asset.empty() || !feed.GetBlock().AssetReleased(assetSequence))
		return;
	const double heapBefore = HeapMiB();
	const std::size_t bytes = asset.size();
	std::vector<std::uint8_t>().swap(asset);
	LOG("[RenderInterface] asset request %u released: %zu bytes, heap %.0f -> %.0f MiB", assetSequence, bytes,
		heapBefore, HeapMiB());
}

} // namespace RenderInterface
