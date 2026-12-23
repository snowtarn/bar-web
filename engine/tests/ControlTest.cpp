#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceControl.h"

using namespace RenderInterface;

namespace {

using Commands = std::vector<std::string>;

// The commands a playback request sends, in a replay that runs at speed 1 with a maximum of 20.
Commands Requested(float speed, bool paused, float maxSpeed = 0.0f)
{
	StandIn::Get().commands.clear();
	PlaybackRequest request{};
	request.speed = speed;
	request.paused = paused ? 1 : 0;
	ApplyPlayback(request, maxSpeed);
	return StandIn::Get().commands;
}

// The commands sent for the two settings.
Commands Settled(int luaUI, int skipLobby, int frame)
{
	StandIn::Reset();
	StandIn::Get().config = {{"RenderInterfaceLuaUI", luaUI}, {"RenderInterfaceSkipLobby", skipLobby}};
	StandIn::Get().frame = frame;
	ApplySettings();
	return StandIn::Get().commands;
}

// The commands sent up to `seconds` after the game's end.
Commands SentAfterGameOver(int luaUI, double seconds)
{
	StandIn::Reset();
	StandIn::Get().config = {{"RenderInterfaceLuaUI", luaUI}};
	QuitAfterGameOver quit;
	quit.Update(99.0);
	quit.GameOver(100.0);
	quit.Update(100.0 + seconds);
	quit.Update(100.0 + seconds);
	return StandIn::Get().commands;
}

} // namespace

TEST("a playback request sends only what it changes")
{
	StandIn::Reset();
	CHECK_EQ(Requested(1.0f, false), Commands{});
	CHECK_EQ(Requested(0.0f, false), Commands{});
	CHECK_EQ(Requested(2.5f, false), Commands{"setspeed 2.500"});
	CHECK_EQ(Requested(1.0f, true), Commands{"pause 1"});
	StandIn::Get().speed.paused = true;
	CHECK_EQ(Requested(1.0f, false), Commands{"pause 0"});
}

TEST("a speed above the maximum raises the maximum first, once")
{
	StandIn::Reset();
	CHECK_EQ(Requested(50.0f, false), (Commands{"setmaxspeed 50.000", "setspeed 50.000"}));
	CHECK_EQ(Requested(50.0f, false, 50.0f), Commands{"setspeed 50.000"});
}

TEST("the settings turn LuaUI off and skip the lobby before the first frame")
{
	CHECK_EQ(Settled(1, 0, 0), Commands{});
	CHECK_EQ(Settled(0, 0, 0), Commands{"luaui disable"});
	CHECK_EQ(Settled(1, 1, 0), Commands{"skip f1"});
	CHECK_EQ(Settled(1, 1, 5), Commands{});
}

TEST("with LuaUI off the engine quits once, a while after the game's end")
{
	CHECK_EQ(SentAfterGameOver(0, 11.0), Commands{});
	CHECK_EQ(SentAfterGameOver(0, 12.0), Commands{"quitforce"});
	CHECK_EQ(SentAfterGameOver(1, 12.0), Commands{});
}

TEST("the playback status is the engine's speed and frame")
{
	StandIn::Reset();
	StandIn::Get().frame = 30;
	StandIn::Get().speed = {4.0f, 3.5f, true, 20.0f};
	const PlaybackStatus status = CurrentPlayback(7, 2, 900);
	CHECK_EQ(status.frame, 30);
	CHECK_EQ(status.wantedSpeed, 4.0f);
	CHECK_EQ(status.speedFactor, 3.5f);
	CHECK_EQ(status.paused, 1u);
	CHECK_EQ(status.requestSequence, 7u);
}

TEST("an asset is the file's bytes, and a missing or too large one leaves nothing behind")
{
	StandIn::Reset();
	StandIn::Get().archiveFiles["a.s3o"] = {1, 2, 3};
	StandIn::Get().archiveFiles["huge"].resize((256u << 20) + 1);
	std::vector<std::uint8_t> bytes{9};
	CHECK(ReadAsset("a.s3o", bytes) == AssetStatus::Ok);
	CHECK_EQ(bytes, (std::vector<std::uint8_t>{1, 2, 3}));
	CHECK(ReadAsset("missing", bytes) == AssetStatus::NotFound);
	CHECK(bytes.empty());
	CHECK(ReadAsset("huge", bytes) == AssetStatus::TooLarge);
	CHECK(bytes.empty());
}
