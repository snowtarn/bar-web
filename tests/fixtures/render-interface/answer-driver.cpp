// Test driver for the answer ring's engine side, built natively:
// engine/render-interface/RenderInterfaceAnswerOutbox.cpp. It queues answers and
// prints the chunks the ring then holds, as the renderer reads them.
//   answer-driver empty     a new ring
//   answer-driver small     one short answer: one chunk
//   answer-driver large     an answer of three chunks, the last one short
//   answer-driver none      an empty answer and a missing source: one empty chunk each
//   answer-driver order     two answers queued: written in order
//   answer-driver full      more chunks than the ring has slots, written as the renderer takes them

#include "RenderInterfaceAnswerOutbox.h"

#include <cstdio>
#include <cstring>
#include <string>

using namespace RenderInterface;

namespace {

void PrintRing(AnswerOutbox& outbox)
{
	const AnswerRing& ring = outbox.Ring();
	std::printf("written=%u taken=%u slots=%u chunkBytes=%u waiting=%zu\n", ring.written, ring.taken, ring.slotCount,
		ring.chunkBytes, outbox.Waiting());
}

// The chunk numbers `from` to `to` (1, 2, …) as the renderer reads them: the text is shown as its first
// byte and length, so that a long answer stays one line.
void PrintChunks(AnswerOutbox& outbox, std::uint32_t from, std::uint32_t to)
{
	for (std::uint32_t n = from; n <= to; ++n) {
		const AnswerChunk& chunk = outbox.Ring().chunks[(n - 1) % ANSWER_SLOTS];
		std::printf("chunk %u: request=%u index=%u/%u status=%u length=%u first=%c\n", n, chunk.requestId,
			chunk.index, chunk.count, chunk.status, chunk.length, chunk.length > 0 ? chunk.data[0] : '-');
	}
}

int Empty()
{
	AnswerOutbox outbox;
	PrintRing(outbox);
	return 0;
}

int Small()
{
	AnswerOutbox outbox;
	outbox.Queue(7, {AnswerStatus::Ok, "hello"});
	outbox.Publish();
	PrintRing(outbox);
	PrintChunks(outbox, 1, 1);
	std::printf("text=%.*s\n", static_cast<int>(outbox.Ring().chunks[0].length), outbox.Ring().chunks[0].data);
	return 0;
}

int Large()
{
	AnswerOutbox outbox;
	outbox.Queue(8, {AnswerStatus::Ok, std::string(2 * ANSWER_CHUNK_BYTES, 'a') + std::string(100, 'b')});
	outbox.Publish();
	PrintRing(outbox);
	PrintChunks(outbox, 1, 3);
	return 0;
}

int None()
{
	AnswerOutbox outbox;
	outbox.Queue(1, {AnswerStatus::Ok, ""});
	outbox.Queue(2, {AnswerStatus::NoSource, ""});
	outbox.Publish();
	PrintRing(outbox);
	PrintChunks(outbox, 1, 2);
	return 0;
}

int Order()
{
	AnswerOutbox outbox;
	outbox.Queue(3, {AnswerStatus::Ok, "x"});
	outbox.Queue(4, {AnswerStatus::Failed, ""});
	outbox.Publish();
	PrintChunks(outbox, 1, 2);
	return 0;
}

int Full()
{
	AnswerOutbox outbox;
	outbox.Queue(9, {AnswerStatus::Ok, std::string(20 * ANSWER_CHUNK_BYTES - 5, 'z')});
	outbox.Publish();
	PrintRing(outbox);
	outbox.Publish(); // no room: nothing changes
	PrintRing(outbox);
	outbox.Ring().taken = 16;
	outbox.Publish();
	PrintRing(outbox);
	PrintChunks(outbox, 17, 20);
	return 0;
}

} // namespace

int main(int argc, char** argv)
{
	if (argc != 2)
		return 2;
	const std::string mode = argv[1];
	if (mode == "empty") return Empty();
	if (mode == "small") return Small();
	if (mode == "large") return Large();
	if (mode == "none") return None();
	if (mode == "order") return Order();
	if (mode == "full") return Full();
	return 2;
}
