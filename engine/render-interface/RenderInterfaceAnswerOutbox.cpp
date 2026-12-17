#include "RenderInterfaceAnswerOutbox.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <cstring>

namespace RenderInterface {

AnswerOutbox::AnswerOutbox()
{
	ring.slotCount = ANSWER_SLOTS;
	ring.chunkBytes = sizeof(AnswerChunk);
}

std::uint32_t AnswerOutbox::ChunksOf(std::size_t textBytes)
{
	return static_cast<std::uint32_t>(std::max<std::size_t>(1, (textBytes + ANSWER_CHUNK_BYTES - 1) / ANSWER_CHUNK_BYTES));
}

void AnswerOutbox::Queue(std::uint32_t requestId, Answer answer)
{
	const std::uint32_t count = ChunksOf(answer.text.size());
	queue.push_back({requestId, std::move(answer), 0, count});
}

std::size_t AnswerOutbox::Waiting() const
{
	std::size_t chunks = 0;
	for (const Pending& pending: queue)
		chunks += pending.count - pending.next;
	return chunks;
}

std::uint32_t AnswerOutbox::FreeSlots()
{
	return ANSWER_SLOTS - (written - LoadAcquire(ring.taken));
}

void AnswerOutbox::Publish()
{
	const std::uint32_t before = written;
	while (!queue.empty() && FreeSlots() > 0) {
		Pending& pending = queue.front();
		WriteChunk(pending);
		++written;
		if (++pending.next == pending.count)
			queue.pop_front();
	}
	if (written != before)
		StoreRelease(ring.written, written);
}

// Writes the pending answer's next chunk into the slot chunk number `written + 1` takes.
void AnswerOutbox::WriteChunk(const Pending& pending)
{
	AnswerChunk& slot = ring.chunks[written % ANSWER_SLOTS];
	const std::size_t from = static_cast<std::size_t>(pending.next) * ANSWER_CHUNK_BYTES;
	const std::size_t length = std::min<std::size_t>(ANSWER_CHUNK_BYTES, pending.answer.text.size() - from);
	slot.requestId = pending.requestId;
	slot.index = pending.next;
	slot.count = pending.count;
	slot.length = static_cast<std::uint32_t>(length);
	slot.status = static_cast<std::uint32_t>(pending.answer.status);
	std::memcpy(slot.data, pending.answer.text.data() + from, length);
}

} // namespace RenderInterface
