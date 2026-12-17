#include "RenderInterfaceControl.h"

#include "Game/Game.h"
#include "Game/GameSetup.h"
#include "Game/UI/GuiHandler.h"
#include "Lua/LuaUI.h"
#include "Sim/Misc/GlobalSynced.h"
#include "System/Config/ConfigHandler.h"
#include "System/FileSystem/VFSHandler.h"
#include "System/FileSystem/VFSModes.h"
#include "System/Log/ILog.h"
#include "System/StringUtil.h"

#include <cstdio>
#include <string_view>

CONFIG(bool, RenderInterfaceLuaUI)
	.defaultValue(true)
	.description("Render interface (bar-web): 0 turns LuaUI (the game's widgets) off once the game has loaded.");

CONFIG(bool, RenderInterfaceSkipLobby)
	.defaultValue(false)
	.description("Render interface (bar-web): 1 reads a replay's time before the game (its recorded lobby wait) at once instead of in real time.");

namespace RenderInterface {

namespace {

constexpr std::size_t MAX_ASSET_BYTES = 256 << 20;

std::string SpeedCommand(float speed)
{
	char text[32];
	std::snprintf(text, sizeof(text), "@@setspeed %.3f", speed);
	return text;
}

std::string MaxSpeedCommand(float speed)
{
	char text[40];
	std::snprintf(text, sizeof(text), "@@setmaxspeed %.3f", speed);
	return text;
}

// Paused as this client sees it. In a replay the demo server pauses without
// telling the simulation (gs->paused stays false), so the client's own flag,
// which the pause command sets, is the one that knows.
bool Paused()
{
	return gs->paused || (game != nullptr && game->paused);
}

} // namespace

void ApplyPlayback(const PlaybackRequest& request, float& maxSpeed)
{
	if (guihandler == nullptr)
		return;
	if (maxSpeed <= 0.0f && gameSetup != nullptr)
		maxSpeed = gameSetup->maxSpeed;
	std::vector<std::string> commands;
	if (request.speed > maxSpeed) {
		commands.push_back(MaxSpeedCommand(request.speed));
		maxSpeed = request.speed;
	}
	if (request.speed > 0.0f && request.speed != gs->wantedSpeedFactor)
		commands.push_back(SpeedCommand(request.speed));
	if ((request.paused != 0) != Paused())
		commands.push_back(request.paused != 0 ? "@@pause 1" : "@@pause 0");
	if (commands.empty())
		return;
	LOG("[RenderInterface] playback request %u: speed %.3f, paused %u", request.sequence, request.speed, request.paused);
	guihandler->RunCustomCommands(commands, false);
}

bool ApplyLuaUISetting()
{
	if (configHandler->GetBool("RenderInterfaceLuaUI"))
		return true;
	if (guihandler == nullptr)
		return false;
	if (luaUI == nullptr)
		return true;
	LOG("[RenderInterface] LuaUI off (RenderInterfaceLuaUI = 0)");
	guihandler->DisableLuaUI();
	return luaUI == nullptr;
}

bool ApplySkipLobbySetting()
{
	if (!configHandler->GetBool("RenderInterfaceSkipLobby") || gs->frameNum > 0)
		return true;
	if (guihandler == nullptr)
		return false;
	LOG("[RenderInterface] reading the replay's time before the game at once (RenderInterfaceSkipLobby = 1)");
	guihandler->RunCustomCommands({"@@skip f1"}, false);
	return true;
}

void QuitAfterGameOver::GameOver(bool luaUIOff, double nowSeconds)
{
	if (luaUIOff && quitAt < 0.0)
		quitAt = nowSeconds + QUIT_DELAY_SECONDS;
}

bool QuitAfterGameOver::Update(double nowSeconds)
{
	if (sent || quitAt < 0.0 || nowSeconds < quitAt || guihandler == nullptr)
		return false;
	LOG("[RenderInterface] game over and LuaUI off: quitting, as BAR's Autoquit widget would");
	guihandler->RunCustomCommands({"@@quitforce"}, false);
	sent = true;
	return true;
}

PlaybackStatus CurrentPlayback(std::uint32_t requestSequence, std::uint32_t epoch, std::uint32_t epochPublish)
{
	PlaybackStatus status{};
	status.epoch = epoch;
	status.epochPublish = epochPublish;
	status.frame = gs->frameNum;
	status.speedFactor = gs->speedFactor;
	status.wantedSpeed = gs->wantedSpeedFactor;
	status.paused = Paused() ? 1 : 0;
	status.requestSequence = requestSequence;
	return status;
}

bool SamePlayback(const PlaybackStatus& a, const PlaybackStatus& b)
{
	return a.frame == b.frame && a.speedFactor == b.speedFactor && a.wantedSpeed == b.wantedSpeed &&
		a.paused == b.paused && a.requestSequence == b.requestSequence && a.epoch == b.epoch &&
		a.epochPublish == b.epochPublish;
}

// The sections CFileHandler(path, SPRING_VFS_ZIP) would look in, in its order,
// but loaded into the caller's buffer: CFileHandler keeps its own copy, which
// made two buffers of every file.
AssetStatus ReadAsset(const std::string& path, std::vector<std::uint8_t>& into)
{
	std::vector<std::uint8_t>().swap(into);
	if (vfsHandler == nullptr)
		return AssetStatus::NotFound;
	const std::string name = StringToLower(path);
	for (const char mode: std::string_view(SPRING_VFS_ZIP)) {
		const CVFSHandler::Section section = CVFSHandler::GetModeSection(mode);
		if (section == CVFSHandler::Section::Error || vfsHandler->LoadFile(name, into, section) != 1)
			continue;
		if (into.size() <= MAX_ASSET_BYTES)
			return AssetStatus::Ok;
		std::vector<std::uint8_t>().swap(into);
		return AssetStatus::TooLarge;
	}
	std::vector<std::uint8_t>().swap(into);
	return AssetStatus::NotFound;
}

} // namespace RenderInterface
