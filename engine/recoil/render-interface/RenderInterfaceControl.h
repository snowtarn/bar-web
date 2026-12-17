// The render interface's channels back into the engine: playback (speed and
// pause, applied through the engine's own unsynced commands, as a widget's
// Spring.SendCommands would) and assets (file bytes from the engine's archives).
// Neither changes simulation state.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <string>
#include <vector>

namespace RenderInterface {

// A speed above the replay's own maximum (the game's MaxSpeed, 20 in BAR's
// replays; `maxSpeed` starts at 0 and holds it, as raised so far) raises the
// maximum first, as /setmaxspeed does: the local viewer of a replay is its
// host, and a seek then runs as fast as the machine allows.
void ApplyPlayback(const PlaybackRequest& request, float& maxSpeed);
// With the setting RenderInterfaceLuaUI = 0, turns BAR's LuaUI off (the
// engine's own "luaui disable"); a viewer that controls playback through the
// interface needs none of its widgets. Returns whether it is done (LuaUI off,
// or left on by the setting), so that the caller asks once.
bool ApplyLuaUISetting();
// With the setting RenderInterfaceSkipLobby = 1, before the first frame, the
// engine's own "skip f1": the demo server hands out the recorded packets up to
// the first frame at once and starts the game without the countdown, instead
// of releasing them at their recorded times (a replay's lobby wait). The same
// packets in the same order; no simulation frame is skipped. Returns whether
// it is done (sent, off by the setting, or the game has begun).
bool ApplySkipLobbySetting();
// With LuaUI off BAR's Autoquit widget does not run, and the engine would play
// on past the replay's end (frames with nothing in them) and never exit. This
// does what that widget does: once the game is over, quit after QUIT_DELAY_SECONDS
// of wall time. With LuaUI on it does nothing (the widget is there).
class QuitAfterGameOver {
public:
	static constexpr double QUIT_DELAY_SECONDS = 12.0; // the widget's
	void GameOver(bool luaUIOff, double nowSeconds);
	// Returns whether it sent the quit command now.
	bool Update(double nowSeconds);

private:
	double quitAt = -1.0; // wall time in seconds; < 0: not quitting
	bool sent = false;
};

PlaybackStatus CurrentPlayback(std::uint32_t requestSequence, std::uint32_t epoch, std::uint32_t epochPublish);
bool SamePlayback(const PlaybackStatus& a, const PlaybackStatus& b);

// Reads `path` from the engine's archives straight into `into` (one buffer, the
// answer itself; whatever `into` held before is freed first).
AssetStatus ReadAsset(const std::string& path, std::vector<std::uint8_t>& into);

} // namespace RenderInterface
