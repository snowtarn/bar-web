// The headless engine sleeps after every simulation frame (CGame::SimFrame, #ifdef HEADLESS: half
// of the frame's spare time), which keeps a late spectator at about x1.7 however long its backlog
// is. This wraps the libc call that sleep reaches (the link has --wrap=nanosleep, see
// RecoilModule.cmake) so that the page, or the recorder of a build for Node (BarRecordCatchUp), can
// switch the sleep off while the engine is behind a live game. No engine source is touched, and simulation does not depend on wall time, so a skipped
// sleep changes how fast frames come, not what they hold.
//
// The page writes `skip` through the engine's shared memory (the address comes from
// bar_sleep_control()): non-zero while catching up, zero otherwise. With it zero the wrapper is
// the plain call. A skip needs a backlog as well: at the live edge the sleep is what keeps the
// engine's loop from spinning (measured: +1 to +1.6 cores without it), so it is taken. Only the
// engine's main thread (Threading::IsMainThread) skips; the other threads' sleeps are theirs.
#include "Net/Protocol/NetMessageTypes.h"
#include "Net/Protocol/NetProtocol.h"
#include "System/Net/RawPacket.h"
#include "System/Platform/Threading.h"

#include <atomic>
#include <cstdint>
#include <ctime>
#include <memory>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define BAR_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define BAR_EXPORT
#endif

namespace {

// Beside `skip`, the page can read how many sleeps were skipped and slept (diagnostics).
struct SleepControl {
	std::atomic<std::uint32_t> skip{0};
	std::atomic<std::uint32_t> skipped{0};
	std::atomic<std::uint32_t> slept{0};
};

SleepControl control;

// A backlog is more than about a second of frames (30) waiting to be simulated, counted as the
// engine's own GetNumQueuedSimFrameMessages does (the frame messages in the connection's queue,
// read without taking them) but stopping once there are enough. At the live edge one or two wait
// (the engine's time budget holds the next one back), and a skip there only makes the loop spin.
constexpr unsigned BACKLOG_FRAMES = 30;

bool IsFrameMessage(const netcode::RawPacket& packet)
{
	return packet.data[0] == NETMSG_NEWFRAME || packet.data[0] == NETMSG_KEYFRAME;
}

bool HasBacklog()
{
	if (clientNet == nullptr)
		return false;
	unsigned frames = 0;
	for (unsigned ahead = 0; frames <= BACKLOG_FRAMES; ++ahead) {
		const std::shared_ptr<const netcode::RawPacket> packet = clientNet->Peek(ahead);
		if (!packet)
			return false;
		frames += IsFrameMessage(*packet) ? 1 : 0;
	}
	return true;
}

} // namespace

extern "C" {

int __real_nanosleep(const struct timespec* request, struct timespec* remain);

BAR_EXPORT void* bar_sleep_control()
{
	return &control;
}

int __wrap_nanosleep(const struct timespec* request, struct timespec* remain)
{
	if (control.skip.load(std::memory_order_relaxed) != 0 && Threading::IsMainThread() && HasBacklog()) {
		control.skipped.fetch_add(1, std::memory_order_relaxed);
		return 0;
	}
	control.slept.fetch_add(1, std::memory_order_relaxed);
	return __real_nanosleep(request, remain);
}

} // extern "C"
