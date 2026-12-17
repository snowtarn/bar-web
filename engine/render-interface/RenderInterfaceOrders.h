// Several units' orders on request: the renderer names up to MAX_ORDER_UNITS
// units, the answer holds each one's queue and rally orders as of one frame,
// in a pool shared by all. Engine-free: the records of a unit are written by
// a function handed in (RenderInterfaceCommands.h reads the engine).
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <optional>
#include <span>

namespace RenderInterface {

// What a unit's orders took of the records given to them.
struct OrderCounts {
	std::uint32_t commandCount = 0;    // commands in its queue
	std::uint32_t commandsWritten = 0; // the queue's records written
	std::uint32_t rallyCount = 0;      // its rally orders
	std::uint32_t rallyWritten = 0;    // rally records written after the queue's
};

// How `capacity` records are shared by a queue of `queue` commands and `rally`
// rally orders: the rally orders first get room (at most MAX_RALLY_COMMANDS),
// the queue the rest.
OrderCounts ShareRecords(std::size_t capacity, std::size_t queue, std::size_t rally);

// The records each of `count` units may take of the pool.
std::size_t RecordsPerUnit(std::size_t count);

// Writes a unit's orders into the records given (nullopt: no such unit).
using FillOrders = std::optional<OrderCounts> (*)(std::uint32_t unitId, std::span<CommandRecord> records);

// The answer to `request` as of `frame`, written into `answer` (its pool
// from the start; the records beyond those used are left as they were).
void BuildOrders(OrdersAnswer& answer, const OrdersRequest& request, std::int32_t frame, FillOrders fill);

// Answers the renderer's orders requests: a new one at once, then again every
// ORDERS_FRAMES simulation frames while it names units.
class Orders {
public:
	explicit Orders(FillOrders fill);

	// On every draw tick; returns whether it answered.
	template <class Block> bool Poll(Block& block, std::int32_t frame)
	{
		if (block.ReadNewOrdersRequest(request)) {
			request.count = std::min<std::uint32_t>(request.count, MAX_ORDER_UNITS);
		} else if (request.count == 0 || frame - answeredFrame < ORDERS_FRAMES) {
			return false;
		}
		BuildOrders(*answer, request, frame, fill);
		block.PublishOrders(*answer);
		answeredFrame = frame;
		++answers;
		return true;
	}

	static constexpr std::int32_t ORDERS_FRAMES = 10;
	std::uint32_t answers = 0;

private:
	FillOrders fill;
	std::unique_ptr<OrdersAnswer> answer; // 66 KB: made once
	OrdersRequest request{};
	std::int32_t answeredFrame = -1;
};

} // namespace RenderInterface
