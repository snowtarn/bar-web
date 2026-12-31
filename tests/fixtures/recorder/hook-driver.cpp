// Runs the recorder's hook (engine/recoil/recorder/RecorderHook.cpp) with a stand-in for the
// engine (engine/), for recorder.bats. Game NAME records to DIR/NAME.gz and DIR/NAME.txt.
//
//   hook-driver quit DIR     game "first", ended by a quit before its game over
//   hook-driver reload DIR   the same ended by a reload, then game "second" to its quit
//   hook-driver death DIR    game "first" with a team's death in it, ended by a quit
//
// It prints how many files are open in DIR after each game, and leaves as a killed process does:
// nothing is written or closed at its end.
#include "EngineStandIn.h"

#include "RecorderHook.h"
#include "RecorderOnRequest.h"
#include "RecorderPieceDump.h"

#include "RenderInterfaceBlock.h"

#include <cstdio>
#include <filesystem>
#include <memory>

#include <unistd.h>

using namespace RenderInterface;

namespace {

constexpr Dimensions SMALL{4, 3, 2, 8.0f, 3, 2, 8, 2, 4, 8, 3, 4, 2, 4, 2, 2, 2, 64.0f, 0, 0, 0, 4};
constexpr int FRAMES = 5;

std::unique_ptr<Block> block;
Locator locator{};

void LoadGame(const std::string& dir, const std::string& name)
{
	BarRecorderStop(); // as BarRenderInterfaceStart does
	block = std::make_unique<Block>(SMALL);
	locator.blockAddress = reinterpret_cast<std::uintptr_t>(block->Bytes().data());
	locator.blockBytes = static_cast<std::uint32_t>(block->Bytes().size());
	config.strings["BarRecordFile"] = dir + "/" + name + ".gz";
	config.strings["BarChecksumFile"] = dir + "/" + name + ".txt";
	BarRecorderStart();
}

void TeamDies()
{
	eventHandler.Send("TeamDied", [](CEventClient& client) { client.TeamDied(0); });
}

void PlayFrames(int first, int end)
{
	for (int frame = first; frame < end; ++frame) {
		block->BeginFrame(frame);
		block->EndFrame(0);
		eventHandler.Send("GameFramePost", [&](CEventClient& client) { client.GameFramePost(frame); });
	}
}

std::size_t OpenFiles(const std::string& dir)
{
	std::size_t open = 0;
	for (const auto& entry: std::filesystem::directory_iterator("/proc/self/fd")) {
		std::error_code gone; // the iterator's own
		open += std::filesystem::read_symlink(entry, gone).string().starts_with(dir) ? 1 : 0;
	}
	return open;
}

// The engine's teardown: the flag is set, then every living team dies.
void EndGame(bool& flag, const std::string& dir)
{
	flag = true;
	TeamDies();
	flag = false;
	std::printf("%zu open\n", OpenFiles(dir));
}

} // namespace

extern "C" const Locator* bar_render_interface() { return &locator; }

namespace Recorder {

void StartPieceDump() {}
void StopPieceDump() {}
OnRequest::OnRequest(std::uint32_t maxUnits) : allyTeams(0), view(maxUnits, 0), details(maxUnits) {}
void OnRequest::Collect(FrameRecord&, std::int32_t) {}

} // namespace Recorder

int main(int argc, char** argv)
{
	if (argc != 3)
		return 2;
	const std::string what = argv[1];
	const std::string dir = argv[2];
	LoadGame(dir, "first");
	PlayFrames(0, 2);
	if (what == "death")
		TeamDies();
	PlayFrames(2, FRAMES);
	EndGame(what == "reload" ? gu->globalReload : gu->globalQuit, dir);
	if (what == "reload") {
		LoadGame(dir, "second");
		PlayFrames(0, FRAMES);
		EndGame(gu->globalQuit, dir);
	}
	std::fflush(stdout);
	_exit(0);
}
