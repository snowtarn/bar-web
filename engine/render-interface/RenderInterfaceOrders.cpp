#include "RenderInterfaceOrders.h"

#include <algorithm>

namespace RenderInterface {

OrderCounts ShareRecords(std::size_t capacity, std::size_t queue, std::size_t rally)
{
	OrderCounts counts;
	counts.commandCount = static_cast<std::uint32_t>(queue);
	counts.rallyCount = static_cast<std::uint32_t>(rally);
	counts.rallyWritten = static_cast<std::uint32_t>(std::min({rally, MAX_RALLY_COMMANDS, capacity}));
	counts.commandsWritten = static_cast<std::uint32_t>(std::min(queue, capacity - counts.rallyWritten));
	return counts;
}

std::size_t RecordsPerUnit(std::size_t count)
{
	return std::min(MAX_DETAIL_COMMANDS, ORDER_POOL_RECORDS / std::max<std::size_t>(count, 1));
}

namespace {

OrdersEntry EntryOf(std::uint32_t unitId, std::uint32_t first, const std::optional<OrderCounts>& counts)
{
	OrdersEntry entry{};
	entry.unitId = unitId;
	entry.first = static_cast<std::uint16_t>(first);
	entry.status = static_cast<std::uint8_t>(counts ? OrdersStatus::Ok : OrdersStatus::NoUnit);
	if (!counts)
		return entry;
	entry.commandsWritten = static_cast<std::uint16_t>(counts->commandsWritten);
	entry.commandCount = static_cast<std::uint16_t>(std::min<std::uint32_t>(counts->commandCount, 0xffff));
	entry.rallyWritten = static_cast<std::uint8_t>(counts->rallyWritten);
	entry.rallyCount = static_cast<std::uint8_t>(std::min<std::uint32_t>(counts->rallyCount, 0xff));
	return entry;
}

} // namespace

void BuildOrders(OrdersAnswer& answer, const OrdersRequest& request, std::int32_t frame, FillOrders fill)
{
	const std::uint32_t count = std::min<std::uint32_t>(request.count, MAX_ORDER_UNITS);
	const std::size_t share = RecordsPerUnit(count);
	std::uint32_t used = 0;
	for (std::uint32_t i = 0; i < count; ++i) {
		const std::uint32_t unitId = request.unitIds[i];
		const auto counts = fill(unitId, std::span<CommandRecord>(answer.pool + used, share));
		answer.entries[i] = EntryOf(unitId, used, counts);
		if (counts)
			used += counts->commandsWritten + counts->rallyWritten;
	}
	answer.requestSequence = request.sequence;
	answer.frame = frame;
	answer.count = count;
	answer.recordsWritten = used;
}

Orders::Orders(FillOrders fill)
	: fill(fill)
	, answer(std::make_unique<OrdersAnswer>())
{
}

} // namespace RenderInterface
