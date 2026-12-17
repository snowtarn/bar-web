// Several units' orders in one request and answer: a selection's command
// queues (and a factory's rally orders) together, as of one frame.
import {
  constant,
  embed,
  enumeration,
  type Item,
  i32,
  record,
  reserved,
  section,
  u8,
  u16,
  u32,
} from "../schema.ts";

export const orders: Item[] = [
  section("Orders"),
  constant("MAX_ORDER_UNITS", "size", 64, "units an orders request names"),
  constant(
    "ORDER_POOL_RECORDS",
    "size",
    2048,
    "command records an orders answer holds, for all its units",
  ),
  record(
    "OrdersRequest",
    288,
    "Several units' orders in one request (written by the renderer): the units whose queues are wanted together, as a selection's.",
    [
      u32("sequence", "odd while being written"),
      u32("count", "unit ids in `unitIds` (0: stop answering)"),
      reserved(6),
      u32("unitIds", "the units", { count: "MAX_ORDER_UNITS" }),
    ],
  ),
  enumeration("OrdersStatus", "OrdersStatus", "u8", "An orders entry's `status`.", [
    ["None", 0],
    ["Ok", 1],
    ["NoUnit", 2, "no such unit"],
  ]),
  record(
    "OrdersEntry",
    16,
    "One unit's orders in an orders answer: its queue's records, then its rally orders, from `first` in the pool.",
    [
      u32("unitId", "the unit"),
      u16("first", "its first record in the pool"),
      u16("commandsWritten", "its queue's records in the pool"),
      u16("commandCount", "commands in its queue (at most 65,535)"),
      u8("rallyWritten", "rally records after the queue's"),
      u8("rallyCount", "a factory's rally orders (`newUnitCommands`)"),
      u8("status", "`OrdersStatus`"),
      reserved(3, "reserved", "u8"),
    ],
  ),
  record(
    "OrdersAnswer",
    66624,
    "The orders answer (written by the engine side, under its sequence): the request's units in its order, each with at most `min(MAX_DETAIL_COMMANDS, ORDER_POOL_RECORDS / count)` records (rally orders first given room), as of `frame`. Answered on the draw tick after a request, then again every 10 frames while it stands.",
    [
      u32("sequence", "odd while being written"),
      u32("requestSequence", "the request it answers"),
      i32("frame", "the simulation frame the queues are from"),
      u32("count", "entries in use"),
      u32("poolOffset", "the command pool, from the answer's start (1,088)"),
      u32("poolCapacity", "records the pool holds (`ORDER_POOL_RECORDS`)"),
      u32("recordsWritten", "records in use in the pool"),
      u32("commandBytes", "32"),
      reserved(8),
      embed("OrdersEntry", "entries", "per unit asked for, in the request's order", {
        count: "MAX_ORDER_UNITS",
      }),
      embed("CommandRecord", "pool", "the command records of every entry", {
        count: "ORDER_POOL_RECORDS",
      }),
    ],
  ),
];
