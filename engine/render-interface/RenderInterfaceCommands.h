// A unit's orders as command records: its queue (a factory's is its build
// queue), then a factory's rally orders (`CFactoryCAI::newUnitCommands`), as
// many as fit. Read through the spring/ layer; engine-free.
#pragma once

#include "RenderInterfaceOrders.h"

#include <cstdint>
#include <optional>
#include <span>

namespace RenderInterface {

// Writes `unit`'s orders into `records` (rally orders first given room).
OrderCounts WriteOrders(int unitId, std::span<CommandRecord> records);

// The same for the unit with id `unitId`; nullopt when there is none.
std::optional<OrderCounts> WriteOrdersOf(std::uint32_t unitId, std::span<CommandRecord> records);

} // namespace RenderInterface
