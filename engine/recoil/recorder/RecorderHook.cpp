// The recorder: writes what the render interface publishes, frame by
// frame, to the file named by the setting BarRecordFile (empty: off). Started
// by BarRecorderStart(), which the render interface's own start calls through
// a weak reference right after creating the exporter. It registers an unsynced,
// read-only event client ordered after the exporter's, so its GameFramePost
// runs on the simulation thread right after the frame was published, and copies
// the block's bytes a renderer would read (RecorderBlockDiff.h), then what the
// exporter writes only on request, for every ally team and unit
// (RecorderOnRequest.h). A file name ending in ".gz" is written gzip-compressed.
// With BarChecksumFile set it also writes each frame's sync checksum as the
// replay logger widget does ("<frame> <checksum>", the value Lua's
// Spring.GetPrevFrameSyncChecksum gives), so that a recording run can check
// the replay's checksums with LuaUI off; and with BarRecordSpeed set
// it plays at that speed with speed control off, as the widget would, but
// also raises the replay's maximum speed to it (usually 20: it held a short
// game's simulation back) and starts the game at once (the countdown of a few
// seconds and the players' time before the game, read at once); with
// BarRecordQuitFrames set it quits that many frames after the game ends (a
// replay's last recorded checksum is about 150 frames after it; the engine
// otherwise plays on for seconds of wall time, thousands of frames). With BarRecordCatchUp set
// a client that is behind a running game does not sleep between frames (wasm/SleepSkip.cpp).
// It only reads the block and the engine; nothing in either changes.
#include "RecorderHook.h"
#include "RecorderPieceDump.h"
#include "RecorderOnRequest.h"
#include "RecorderBlockDiff.h"
#include "RecorderSink.h"

#include "RenderInterfaceExporter.h"

#include "Game/GlobalUnsynced.h"
#include "Game/UI/GuiHandler.h"
#include "System/Config/ConfigHandler.h"
#include "System/EventClient.h"
#include "System/EventHandler.h"
#include "System/Log/ILog.h"
#include "System/Sync/SyncChecker.h"

#include <atomic>
#include <chrono>
#include <cstdio>
#include <memory>
#include <string>
#include <vector>

CONFIG(std::string, BarRecordFile)
	.defaultValue("")
	.description("Recorder: write the render interface's frames to this file (empty: off).");

CONFIG(float, BarRecordSpeed)
	.defaultValue(0.0f)
	.description("Recorder: play at this speed with speed control off from the start, without the countdown (0: leave it).");

CONFIG(int, BarRecordQuitFrames)
	.defaultValue(0)
	.description("Recorder: quit this many frames after the game is over (0: leave it to others).");

CONFIG(bool, BarRecordCatchUp)
	.defaultValue(false)
	.description("Recorder: skip the engine's sleep after a frame while more than a second of a running game waits (wasm builds only).");

CONFIG(std::string, BarChecksumFile)
	.defaultValue("")
	.description("Recorder: write each frame's sync checksum to this file, as the replay logger widget does (empty: off).");

extern "C" const RenderInterface::Locator* bar_render_interface();
extern "C" __attribute__((weak)) void* bar_sleep_control(); // wasm/SleepSkip.cpp: not in native builds

namespace {

// After the exporter (20000): called once the frame is published.
constexpr int EVENT_ORDER = 20001;
constexpr int LOG_FRAMES = 1800; // one line per minute of game time

class RecorderClient final : public CEventClient {
public:
	RecorderClient(std::unique_ptr<Recorder::Sink> sink, std::string path, std::FILE* checksums)
		: CEventClient("[Recorder]", EVENT_ORDER, false)
		, sink(std::move(sink))
		, path(std::move(path))
		, checksums(checksums)
	{
		eventHandler.AddClient(this);
	}

	~RecorderClient() override { CloseFiles(); }

	bool WantsEvent(const std::string& eventName) override
	{
		return eventName == "GameFramePost" || eventName == "GameOver" || eventName == "TeamDied" ||
			eventName == "Update";
	}

	void GameFramePost(int frameNum) override
	{
		lastFrame = frameNum;
		LogChecksum(frameNum);
		QuitWhenDue(frameNum);
		const auto start = std::chrono::steady_clock::now();
		const RenderInterface::Locator* locator = bar_render_interface();
		if (locator->blockAddress == 0 || !sink)
			return;
		const std::span<const std::byte> block(
			reinterpret_cast<const std::byte*>(static_cast<std::uintptr_t>(locator->blockAddress)), locator->blockBytes);
		buffer.clear();
		if (!blockDiff)
			Begin(block);
		Recorder::FrameRecord record(buffer);
		const std::int32_t frame = blockDiff->Collect(record);
		onRequest->Collect(record, frame);
		record.Finish(frame);
		Write();
		seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
		if (blockDiff->Frames() % LOG_FRAMES == 0)
			Log("frame");
	}

	// The speed is set before the first frame, and the game started at once: a replay's
	// time before the game (the players getting ready) is not played in real time.
	void Update() override
	{
		if (!speedSet)
			SetSpeed();
	}

	// The recording ends with the game: after it the engine plays on for as
	// long as its wall-clock timing says, which would make the file's end
	// differ from run to run.
	void GameOver(const std::vector<unsigned char>&) override
	{
		Log("game over, recording ends");
		sink.reset();
		const int frames = configHandler->GetInt("BarRecordQuitFrames");
		if (frames > 0)
			quitAtFrame = lastFrame + frames;
	}

	// A quit or a reload may come before the game's end: the engine then lets every team die
	// (CGame::KillSimulation), and the files are finished there.
	void TeamDied(int) override
	{
		if (gu->globalQuit || gu->globalReload)
			CloseFiles();
	}

private:
	// Writes what is queued, and ends the gzip stream.
	void CloseFiles()
	{
		sink.reset();
		if (checksums != nullptr)
			std::fclose(checksums);
		checksums = nullptr;
	}

	void SetSpeed()
	{
		const float speed = configHandler->GetFloat("BarRecordSpeed");
		if (guihandler == nullptr && speed > 0.0f)
			return; // not yet: asked again at the next update
		speedSet = true;
		if (speed <= 0.0f)
			return;
		char maxSpeed[40];
		char setSpeed[40];
		std::snprintf(maxSpeed, sizeof(maxSpeed), "@@setmaxspeed %.3f", speed);
		std::snprintf(setSpeed, sizeof(setSpeed), "@@setspeed %.3f", speed);
		LOG("[Recorder] playing at speed %.3f, speed control off", speed);
		guihandler->RunCustomCommands({maxSpeed, setSpeed, "@@speedcontrol 0", "@@skip f1"}, false);
	}

	void QuitWhenDue(int frame)
	{
		if (quitAtFrame < 0 || frame < quitAtFrame || guihandler == nullptr)
			return;
		LOG("[Recorder] frame %d, %d frames after the game's end: quitting", frame, configHandler->GetInt("BarRecordQuitFrames"));
		quitAtFrame = -1;
		guihandler->RunCustomCommands({"@@quitforce"}, false);
	}

	// The previous frame's checksum, written as the widget writes it in GameFrame(frame).
	void LogChecksum(int frame)
	{
		if (checksums == nullptr || frame == 0)
			return;
#ifdef SYNCCHECK
		const unsigned checksum = CSyncChecker::GetPrevChecksum();
#else
		const unsigned checksum = 0;
#endif
		std::fprintf(checksums, "%d %08x\n", frame - 1, checksum);
	}

	void Begin(std::span<const std::byte> block)
	{
		blockDiff = std::make_unique<Recorder::BlockDiff>(block);
		buffer = Recorder::RawFileHeader(block);
		const auto* header = reinterpret_cast<const RenderInterface::Header*>(block.data());
		onRequest = std::make_unique<Recorder::OnRequest>(header->maxUnits);
	}

	void Write()
	{
		if (!sink->Write(buffer)) {
			LOG_L(L_ERROR, "[Recorder] writing %s failed (%s); recording stops", path.c_str(), sink->Error().c_str());
			sink.reset();
			return;
		}
		bytes += buffer.size();
	}

	void Log(const char* when) const
	{
		const std::uint64_t frames = blockDiff ? blockDiff->Frames() : 0;
		LOG("[Recorder] %s: %llu frames, %llu bytes, mean %.1f us per frame", when,
			static_cast<unsigned long long>(frames), static_cast<unsigned long long>(bytes),
			frames > 0 ? seconds * 1e6 / static_cast<double>(frames) : 0.0);
	}

	std::unique_ptr<Recorder::Sink> sink;
	std::string path;
	std::unique_ptr<Recorder::BlockDiff> blockDiff;
	std::unique_ptr<Recorder::OnRequest> onRequest;
	std::vector<std::uint8_t> buffer;
	std::uint64_t bytes = 0;
	double seconds = 0.0;
	bool speedSet = false;
	int quitAtFrame = -1;
	int lastFrame = 0;
	std::FILE* checksums; // line-buffered: whole lines are on disk however the engine ends
};

std::FILE* OpenChecksumFile()
{
	const std::string path = configHandler->GetString("BarChecksumFile");
	if (path.empty())
		return nullptr;
	std::FILE* file = std::fopen(path.c_str(), "w");
	if (file == nullptr) {
		LOG_L(L_ERROR, "[Recorder] cannot open %s; no checksums written", path.c_str());
		return nullptr;
	}
	std::setvbuf(file, nullptr, _IOLBF, 0);
	return file;
}

// Deleted when the next game of the process starts, not at the process's end.
RecorderClient* recorder = nullptr;
std::atomic<std::uint32_t>* skipSleep = nullptr;

// Sets the first word of SleepSkip.cpp's control, as a page does.
void SkipSleepWhenBehind()
{
	if (!configHandler->GetBool("BarRecordCatchUp"))
		return;
	if (bar_sleep_control == nullptr) {
		LOG_L(L_WARNING, "[Recorder] this build cannot skip the engine's sleep (BarRecordCatchUp)");
		return;
	}
	skipSleep = static_cast<std::atomic<std::uint32_t>*>(bar_sleep_control());
	skipSleep->store(1, std::memory_order_relaxed);
	LOG("[Recorder] no sleep between frames while behind the game");
}

} // namespace

void BarRecorderStart()
{
	Recorder::StartPieceDump();
	const std::string path = configHandler->GetString("BarRecordFile");
	if (path.empty())
		return;
	auto sink = Recorder::OpenSink(path);
	if (!sink) {
		LOG_L(L_ERROR, "[Recorder] cannot open %s; not recording", path.c_str());
		return;
	}
	LOG("[Recorder] recording to %s", path.c_str());
	SkipSleepWhenBehind();
	recorder = new RecorderClient(std::move(sink), path, OpenChecksumFile());
}

void BarRecorderStop()
{
	Recorder::StopPieceDump();
	delete recorder;
	recorder = nullptr;
	if (skipSleep != nullptr) {
		skipSleep->store(0, std::memory_order_relaxed);
		skipSleep = nullptr;
	}
}
