#include "RenderInterfaceCommands.h"

#include "SpringUnits.h"

namespace RenderInterface {

namespace {

CommandRecord RecordOf(const Spring::Command& command)
{
	CommandRecord record{};
	record.id = command.id;
	record.options = command.options;
	record.paramCount = static_cast<std::uint32_t>(command.params.size());
	for (std::size_t i = 0; i < COMMAND_PARAMS && i < command.params.size(); ++i)
		record.params[i] = command.params[i];
	return record;
}

void WriteRecords(const std::vector<Spring::Command>& commands, CommandRecord* records)
{
	for (std::size_t i = 0; i < commands.size(); ++i)
		records[i] = RecordOf(commands[i]);
}

} // namespace

OrderCounts WriteOrders(int unitId, std::span<CommandRecord> records)
{
	// a factory's queue is its build queue, and its own orders are those its new units get
	const std::optional<int> factoryQueue = Spring::GetFactoryCommandCount(unitId);
	const bool factory = factoryQueue.has_value();
	const int queue = factory ? *factoryQueue : Spring::GetUnitCommandCount(unitId);
	const int rally = factory ? Spring::GetUnitCommandCount(unitId) : 0;
	const OrderCounts counts = ShareRecords(records.size(), static_cast<std::size_t>(queue), static_cast<std::size_t>(rally));
	const int written = static_cast<int>(counts.commandsWritten);
	WriteRecords(factory ? Spring::GetFactoryCommands(unitId, written) : Spring::GetUnitCommands(unitId, written), records.data());
	if (factory)
		WriteRecords(Spring::GetUnitCommands(unitId, static_cast<int>(counts.rallyWritten)), records.data() + counts.commandsWritten);
	return counts;
}

std::optional<OrderCounts> WriteOrdersOf(std::uint32_t unitId, std::span<CommandRecord> records)
{
	const int id = static_cast<int>(unitId);
	if (!Spring::ValidUnitID(id))
		return std::nullopt;
	return WriteOrders(id, records);
}

} // namespace RenderInterface
