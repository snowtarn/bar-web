// The engine side of the answer ring (docs/snapshot.md, "Answer ring"): the
// answers of LuaUI's data source wait here and are written into the ring in
// chunks, as many as the renderer has left slots for on each draw tick. The ring
// lies beside the block, never in it; the locator gives its address. Engine-free,
// so it is unit-tested natively.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <deque>
#include <string>

namespace RenderInterface {

struct Answer {
	AnswerStatus status;
	std::string text;
};

class AnswerOutbox {
public:
	AnswerOutbox();

	// The ring the renderer reads (its address goes into the locator).
	AnswerRing& Ring() { return ring; }

	// Puts an answer to request `requestId` in the queue (an empty text is one chunk).
	void Queue(std::uint32_t requestId, Answer answer);
	// Writes the queued chunks that fit into the ring's free slots, then `written`.
	void Publish();
	// Chunks still waiting for a slot.
	std::size_t Waiting() const;

	static std::uint32_t ChunksOf(std::size_t textBytes);

private:
	struct Pending {
		std::uint32_t requestId;
		Answer answer;
		std::uint32_t next; // the chunk to write next
		std::uint32_t count;
	};

	std::uint32_t FreeSlots();
	void WriteChunk(const Pending& pending);

	AnswerRing ring{};
	std::uint32_t written = 0;
	std::deque<Pending> queue;
};

} // namespace RenderInterface
