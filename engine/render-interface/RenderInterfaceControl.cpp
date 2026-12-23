#include "RenderInterfaceControl.h"

#include "SpringGame.h"

#include <cstdio>

namespace RenderInterface {

namespace {

constexpr std::size_t MAX_ASSET_BYTES = 256 << 20;

std::string SpeedCommand(const char* command, float speed)
{
	char text[40];
	std::snprintf(text, sizeof(text), "%s %.3f", command, speed);
	return text;
}

bool LuaUIOff()
{
	return Spring::GetConfigInt("RenderInterfaceLuaUI") == 0;
}

} // namespace

void ApplyPlayback(const PlaybackRequest& request, float& maxSpeed)
{
	const Spring::GameSpeed now = Spring::GetGameSpeed();
	if (maxSpeed <= 0.0f)
		maxSpeed = now.setupMaximum;
	std::vector<std::string> commands;
	if (request.speed > maxSpeed) {
		commands.push_back(SpeedCommand("setmaxspeed", request.speed));
		maxSpeed = request.speed;
	}
	if (request.speed > 0.0f && request.speed != now.wanted)
		commands.push_back(SpeedCommand("setspeed", request.speed));
	if ((request.paused != 0) != now.paused)
		commands.push_back(request.paused != 0 ? "pause 1" : "pause 0");
	if (commands.empty())
		return;
	Spring::Echo("[RenderInterface] playback request %u: speed %.3f, paused %u", request.sequence, request.speed, request.paused);
	Spring::SendCommands(commands);
}

void ApplySettings()
{
	if (LuaUIOff()) {
		Spring::Echo("[RenderInterface] LuaUI off (RenderInterfaceLuaUI = 0)");
		Spring::SendCommands({"luaui disable"});
	}
	if (Spring::GetConfigInt("RenderInterfaceSkipLobby") != 0 && Spring::GetGameFrame() <= 0) {
		Spring::Echo("[RenderInterface] reading the replay's time before the game at once (RenderInterfaceSkipLobby = 1)");
		Spring::SendCommands({"skip f1"});
	}
}

void QuitAfterGameOver::GameOver(double nowSeconds)
{
	if (LuaUIOff() && quitAt < 0.0)
		quitAt = nowSeconds + QUIT_DELAY_SECONDS;
}

void QuitAfterGameOver::Update(double nowSeconds)
{
	if (sent || quitAt < 0.0 || nowSeconds < quitAt)
		return;
	Spring::Echo("[RenderInterface] game over and LuaUI off: quitting, as BAR's Autoquit widget would");
	Spring::SendCommands({"quitforce"});
	sent = true;
}

PlaybackStatus CurrentPlayback(std::uint32_t requestSequence, std::uint32_t epoch, std::uint32_t epochPublish)
{
	const Spring::GameSpeed now = Spring::GetGameSpeed();
	PlaybackStatus status{};
	status.epoch = epoch;
	status.epochPublish = epochPublish;
	status.frame = Spring::GetGameFrame();
	status.speedFactor = now.current;
	status.wantedSpeed = now.wanted;
	status.paused = now.paused ? 1 : 0;
	status.requestSequence = requestSequence;
	return status;
}

bool SamePlayback(const PlaybackStatus& a, const PlaybackStatus& b)
{
	return a.frame == b.frame && a.speedFactor == b.speedFactor && a.wantedSpeed == b.wantedSpeed &&
		a.paused == b.paused && a.requestSequence == b.requestSequence && a.epoch == b.epoch &&
		a.epochPublish == b.epochPublish;
}

AssetStatus ReadAsset(const std::string& path, std::vector<std::uint8_t>& into)
{
	std::vector<std::uint8_t>().swap(into);
	const bool found = Spring::LoadFile(path, into);
	if (found && into.size() <= MAX_ASSET_BYTES)
		return AssetStatus::Ok;
	std::vector<std::uint8_t>().swap(into);
	return found ? AssetStatus::TooLarge : AssetStatus::NotFound;
}

} // namespace RenderInterface
